function vagueVideoFeedback(text) {
  return /^(?:(?:我|个人|感觉|觉得|我觉得|这个|刚才的|现在的|这版|这条|这个方案|这版视频)\s*)*(?:不太喜欢|不喜欢|不行|不对|不好看|不满意|太奇怪了?|不太对|不太行|不是我想要的|不是这样的|重来|重新做|重做|换一个|换个方案|再想一个)[。！!？?，,啦了啊吧\s]*$/.test(text.trim());
}

function cleanVideoRequirements(text) {
  return String(text||'').split('，').filter(line=>line&&!vagueVideoFeedback(line)&&!videoGuideIntent(line)).join('，');
}

function videoGuideIntent(text) {
  const plain=text.trim().replace(/[\s。！!？?啊呀哈吧呢]+$/g,'');
  if(/^(?:我想|帮我|请|还|也)?(?:需要有|需要|要有|要|加上|加个|加|做个|做|编辑|试听)?(?:一段)?(?:口播(?:稿)?|配音|旁白|声音)(?:怎么加|在哪|在哪里|怎么弄)?$/.test(plain))return 'voice';
  if(/^(?:(?:看看|看|播放|预览|下载|返回|回到|生成)?(?:当前的?|成片)?(?:视频|成片)|成片在哪|视频在哪|视频在哪里)$/.test(plain))return 'video';
  if(/^(?:我|我们|店里)?(?:接下来|现在|然后)?(?:还)?(?:要|该|需要|得)?(?:准备什么|做什么|拍什么|给你什么|提供什么|需要什么|怎么做|怎么开始|怎么办|怎么拍|缺什么|下一步做什么)$/.test(plain))return 'ready';
  if(/^(?:帮我|能不能|可以|麻烦)?(?:换一下|换一个|换个|换一版|换个思路|换个方案|换种拍法|换个拍法|再想一个|再来一版|重做|重新做)$/.test(plain))return 'alternate';
  return '';
}

function videoBusinessGoal(text) {
  if(/招揽|拉客|引流|客人不多|没什么客人|客流少|(?:吸引|多|让).{0,10}(?:顾客|客人|人)?.{0,5}(?:到店|进店|来店)/.test(text))return 'visit';
  if(/(?:引导|希望|想让|多).{0,12}(?:下单|购买|团购)|提高销量/.test(text))return 'buy';
  if(/让.{0,8}(?:预约|咨询)|多些预约/.test(text))return 'ask';
  return '';
}

// Rebase hand edits on a refreshed recommendation. Keep hand edits on overlapping spans.
function mergeMerchantPrompt(previous,manual,next){
  if(manual==null||manual===previous)return next;
  if(!previous||!manual||next===previous||manual===next)return manual;
  const base=Array.from(previous);
  function changes(other){
    const to=Array.from(other);
    let left=0,end=base.length,stop=to.length;
    while(left<end&&left<stop&&base[left]===to[left])left++;
    while(end>left&&stop>left&&base[end-1]===to[stop-1]){end--;stop--}
    const n=end-left,m=stop-left;
    if(!n||!m||n*m>1500000)return [{a:left,b:end,text:to.slice(left,stop).join('')}];
    const w=m+1,d=new Uint16Array((n+1)*w);
    for(let i=n-1;i>=0;--i)for(let j=m-1;j>=0;--j){
      const k=i*w+j;
      d[k]=base[left+i]===to[left+j]?1+d[k+w+1]:Math.max(d[k+w],d[k+1]);
    }
    const spans=[];let i=0,j=0;
    while(i<n||j<m){
      if(i<n&&j<m&&base[left+i]===to[left+j]){i++;j++;continue}
      const a=i,start=j;
      while(i<n||j<m){
        if(i<n&&j<m&&base[left+i]===to[left+j])break;
        if(j===m||i<n&&d[i*w+j+w]>=d[i*w+j+1])i++;else j++;
      }
      spans.push({a:left+a,b:left+i,text:to.slice(left+start,left+j).join('')});
    }
    return spans;
  }
  const edits=changes(manual);
  const updates=changes(next).filter(x=>!edits.some(y=>
    (x.a<y.b&&x.b>y.a)||(x.a===x.b&&x.a===y.a&&y.a===y.b&&x.text===y.text)));
  const patches=[...edits,...updates].sort((x,y)=>x.a-y.a||x.b-y.b);
  let pos=0,result='';
  for(const p of patches){result+=base.slice(pos,p.a).join('')+p.text;pos=p.b}
  return result+base.slice(pos).join('');
}

function merchantAdBrief({title,focus,price,unit,closing,script,goal,storeName}){
  const goalName=cinemaEngine.goals[goal]?.label||'商品介绍';
  return [
    (storeName?'为「'+storeName+'」':'')+'制作一条'+(title?'介绍「'+title+'」的':'')+'广告短片，目标是'+goalName+'。',
    '先展示整体，再拍'+(focus?'能体现「'+focus+'」的细节':'关键细节')+'，最后回到完整商品或服务画面。',
    price?'店内价 '+price+' 元 / '+unit+'，用字幕清晰展示。':'',
    script?'讲解稿 '+script:'',
    '片尾引导 '+(closing||'欢迎到店了解')+'。保留实物外观，不虚构优惠。'
  ].filter(Boolean).join('\n');
}


function createVideoConsultation(context = {}, saved = null) {
  const product = String(context.productName || '').trim();
  const opening = product ? '准备介绍「'+product+'」。想改哪处，直接告诉我就行。'
    : '想宣传什么？说一个商品、服务或活动名称就能开始。';
  const draft = {
    subject: product, focus: '', concern: '', visual: '', closing: '', requirements: '',
    seconds: 0, method: '', channel: '', openingShot: '', price: '', priceUnit: ''
  };
  const recommendation = {};
  let manualPrompt=saved?.manualPrompt??null,defaultPrompt='';
  function editPrompt(value){
    manualPrompt=value;
    if(brief)brief.prompt=value??defaultPrompt;
    return brief;
  }
  let brief = null;
  const fields = ['subject','focus','concern','visual','closing','requirements'];
  const openingCue = /第一镜(?:头)?|一开场|一开始|开头|开场|先从|先看|先拍|先给|先用|先放/;
  const closingCue = /片尾|结尾|收尾|最后|行动引导|欢迎|扫码|私信|进店|(?:吸引|引导|希望|想让|让|请|鼓励|邀请|提醒).{0,10}(?:到店|来店|下单|购买|预约|试穿|咨询)|到店(?:看看|试|购买|下单|取|体验|自提)|(?:美团|团购|顾客|线上).{0,6}下单/;
  const visualCue = /开头|开场|镜头|画面|风格|节奏|色调|暖色|冷色|偏暖|暖一点|冷一点|氛围|明亮|机位|字幕|配乐|口播|出镜|人脸|特写|近景|远景|全景|全貌|运镜|推近|拉远|切面|门头|俯拍|慢动作|清新一点|活泼一点|快一点|慢一点|先拍|再拍|拍完|拍摄|拍清|展示|过程|^现场(?:制作|切|出餐|打包|称重)/;
  const labels = [
    ['subject', /^(?:主推|主题|商品|产品|服务|活动|介绍的东西)(?:改为|改成|换成|是|[:：])\s*/],
    ['focus', /^(?:主要卖点|商品卖点|卖点|内容重点|重点|主打|突出|强调|最想让顾客记住的|我的回答|回答)(?:\s*(?:改为|改成|换成|是|[:：]))?\s*/],
    ['concern', /^(?:(?:顾客|客户|大家)(?:还|也|最|比较|特别|真正|比较常)?(?:常问|在问|问|担心|顾虑|关心)|(?:再|也)?(?:补充|加上)?(?:顾客|客户)(?:的)?(?:顾虑|问题))(?:\s*(?:改为|改成|换成|是|[:：]))?\s*/],
    ['visual', /^(?:画面(?:和风格)?|拍法|风格|镜头(?:安排)?)(?:\s*(?:改为|改成|换成|[:：]))\s*/],
    ['closing', /^(?:片尾|结尾|收尾|行动引导)(?:\s*(?:改为|改成|换成|[:：]|(?:就|再|加上)?(?:说|写|放)))\s*/],
    ['requirements', /^(?:同时|另外)?(?:其他要求|补充要求)(?:\s*(?:改为|改成|换成|[:：]))\s*/]
  ];
  const ratioPattern = /(?<!\d)(?:16\s*[:：比]\s*9|9\s*[:：比]\s*16|1\s*[:：比]\s*1|3\s*[:：比]\s*4)(?!\d)|横[版屏]|竖[版屏]|正方形|方形/g;
  function ratiosOf(text) {
    const matches = text.match(ratioPattern) || [];
    const exact = matches.filter(s=>/^\d/.test(s));
    return [...new Set((exact.length ? exact : matches).map(s=>/^横/.test(s)?'16:9':/^竖/.test(s)?'9:16':
      /方形/.test(s)?'1:1':s.replace(/\s/g,'').replace(/[：比]/,':')))];
  }
  function add(values,key,text) {
    const value = text.trim().replace(/^[：:]+|[。！？；]+$/g,'').trim();
    if (value) (values[key] ||= []).push(value);
  }

  const saleUnit='盒|斤|公斤|袋|包|箱|瓶|杯|碗|盘|串|支|只|件|条|双|套|份|个|束|次|人|小时|台|辆|组|单|平方米';
  const money=new RegExp('(?:[每一1]('+saleUnit+'))?\\s*[¥￥]?(\\d{1,5}(?:\\.\\d{1,2})?)\\s*(?:元|块钱?)(?:\\s*(?:/|每|一|1)?\\s*('+saleUnit+'))?');
  // In 十九块九一盒, 九 is the fraction, while 一 starts the unit.
  const fraction='(?![一1]\\s*(?:'+saleUnit+')|\\d+\\s*秒)([零〇一二三四五六七八九\\d])';
  const spokenPrice=new RegExp('(?<![.\\d])(\\d{1,5})\\s*块(?:钱)?\\s*'+fraction+'(?:毛|角)?(?:'+fraction+'分?)?','g');
  const spokenNumber=new RegExp('([零〇一二两三四五六七八九十百千]{1,9}|\\d+)(?:点([零〇一二三四五六七八九\\d]{1,2}))?(?=\\s*(?:秒|[元块](?=钱|'+saleUnit+'|开头|开场|先拍|顾客|客户|[零〇一二三四五六七八九\\d每，。！？、,;；\\s/]|$)))','g');
  // Only interpret numbers next to a price, duration or supported aspect ratio.
  // Product names like 三文鱼、三元牛奶 and 六个核桃 should stay intact.
  function spokenInput(input){
    const digit=c=>/[0-9]/.test(c)?c:c==='两'?'2':c==='〇'?'0':String('零一二三四五六七八九'.indexOf(c));
    const integer=s=>{
      if(!/[十百千]/.test(s))return [...s].map(digit).join('');
      let total=0,n=null,last=10000;
      for(const c of s){
        const unit=({十:10,百:100,千:1000})[c];
        if(unit){
          if(unit>=last||(!n&&!(c==='十'&&!total)))return null;
          total+=(n||1)*unit;n=null;last=unit;
        }else{
          if(n)return null;
          n=Number(digit(c));
        }
      }
      return String(total+(n||0));
    };
    return input.replace(/[０-９．]/g,c=>c.normalize('NFKC'))
      .replace(/十六比九|九比十六|一比一|三比四/g,s=>({'十六比九':'16:9','九比十六':'9:16','一比一':'1:1','三比四':'3:4'})[s])
      .replace(spokenNumber,
        (all,n,f)=>{const base=integer(n);return base==null?all:base+(f?'.'+[...f].map(digit).join(''):'')})
      .replace(spokenPrice,(_,n,j,f)=>n+'.'+digit(j)+(f?digit(f):'')+'元')
      .replace(/^(?:请问|加上|补充|帮我补充)(?=(?:顾客|客户)(?:还|也|最)?(?:关心|常问|担心))/,'')
      .replace(/([^\s，。！？；、,;])\s*(?=开头先拍|开场先拍|(?<=[元块秒盒斤袋瓶杯份件装])先拍|顾客(?:还|也|最)?(?:关心|常问|担心)|客户(?:关心|常问)|吸引顾客|想让顾客到店|引导顾客到店)/g,'$1，');
  }

  // Keep the quoted price in one place. Instructions about it are not selling points.
  function extractPrice(text,values) {
    if(/^(?:我的回答|回答|顾客|客户|片尾|结尾)/.test(text))return text;
    const hide=/(?:不显示|不要|去掉|删掉|隐藏)(?:店内)?(?:价格|售价)|(?:价格|售价)(?:去掉|删掉|不要|不显示|隐藏)/;
    if(hide.test(text)){
      values.price='';
      return text.replace(hide,'').replace(/^(?:请|帮我|把)+$/,'').trim();
    }
    const line=text.normalize('NFKC'),m=money.exec(line);
    if(!m||Number(m[2])<=0||money.test(line.slice(m.index+m[0].length)))return text;
    const left=line.slice(0,m.index).trim();
    if(/[\d.]$|满|立减|优惠券|运费|减免|折扣|减$|便宜$|不要|不是/.test(left))return text;
    values.price=m[2];
    values.priceUnit=m[3]||m[1]||'';
    const head=left.replace(/(?:(?:请|帮我|把|将|再|我想|想|要|商品|店内|门店|原来|原|现在|的|新|只|售价|价格|单价|定价|特价|卖|仅需|调为|改成|改为|换成|调整为|改到|降到|定为|改|是|:|\s)+)$/,'');
    return (head+line.slice(m.index+m[0].length)).trim();
  }

  // Requests for a format, duration or channel alone do not identify a subject.
  function subjectOf(value,values,first) {
    if(first&&/^(?:最近|这几天|这段时间|这阵子|想|我想|我们|店里)?(?:店里)?(?:客人不多|没什么客人|生意不太好|生意淡|客流少|招揽点生意|招揽顾客|引流|拉点客|让更多人知道|提高销量|多些预约|推广一下|宣传新品|宣传本店|推店里的新品)$/.test(value))return '';
    let text = value.replace(/^(?:(?:请|麻烦|可以|能不能|能否|帮我|给我|给咱们|你好|您好)\s*)+/, '');
    const when = /^(今天|明天|周末|本周末|这个周末|这周|下周|周[一二三四五六日天])(?=(?:我|我们)?(?:想|要|打算|准备|主推|推|宣传|介绍|拍|做))/.exec(text);
    if (when) text = text.slice(when[0].length);
    text = text.replace(/^(?:这次|主要|就)?(?:(?:我们|我)?(?:想要|想|要|打算|准备|计划))?(?:帮我|给我)?/,'');
    if(first)text=text.replace(/^先(?=介绍|宣传|推广)/,'');
    const explicit = /^(?:主推|推荐|推广|宣传|介绍|推|卖|拍|做|制作|生成|来(?:一?[个条段])|(?:给|为).+(?:拍|做)|改成|换成)/.test(text);
    if (!first && !explicit) return '';
    if (/^(?:拍|做).{0,5}(?:特写|近景|全景|镜头|画面|片尾|开头|开场|风格)/.test(text) ||
        /^(?:改成|换成)/.test(text) && visualCue.test(text)) return '';
    text = text.replace(/^(?:为|给)(.+?)(?:做|拍|制作|生成)(?:一?[个条段])?(?:宣传|介绍|推广|促销)?(?:短?视频|宣传片|短片)$/, '$1')
      .replace(/^(?:主推|推荐|推广|宣传|介绍|推|卖|拍摄|拍|做|制作|生成|来|改成|换成)(?:一下|一?[个条段])?(?:短?视频)?(?:关于|有关|介绍|宣传|推广)?(?:一下)?\s*/, '')
      .replace(/(?:的)?(?:宣传|推广|介绍)?(?:短?视频|宣传片|短片|广告片|广告|文案|拍摄方案|方案)(?:吧|可以吗|好吗)?$/, '')
      .replace(/^(?:我们|我)(?:家的|家|店里的|店铺的|的)/,'')
      .replace(/^(?:我们)?(?:店里的|本店的|咱们店里的|店里新上的)/,'')
      .replace(/^(?:店里|本店|咱们店里)(?:最近)?(?:有|上新了?)(?:一款|个)?/,'')
      .replace(/^(?:是|的|关于|一下|[:：])\s*/,'').trim();
    if(/^(?:我|我们|片|视频吧|拍什么|做什么|没想法|帮我做一个|不知道|你看着办|做个|简单的|短的|宣传一下|能帮我吗|想做个|制作|宣传片|想法|短视频|视频|广告|方案|建议)$/.test(text))return '';
    if (!text || /^(?:好|好的|你好|您好|在吗|测试|谢谢|可以|继续|确认|没想好|随便|你来定|没要求|没什么要求|没有|不清楚|什么|一下|清楚|一个|一条|商品|产品|服务|活动|商品视频|店里|小店|本店|店铺|宣传|营销|引流|促销|看看|这个|这个商品|这个产品|这个东西|帮我|帮忙|想|要|请|来|个|拍|做|的|吧|可以吗|好吗)$/.test(text)) return '';
    if (/^(?:怎么|怎样|如何|能不能|能做什么|有什么|有没有|我想|希望|让顾客|给我|试试|帮我|先拍|先看|先从|开头|片尾|结尾|画面|风格|镜头|节奏|时长|比例|尺寸|添加|补充|换个|改一下|再拍|别|不要|不用|用(?:照片|图片|实拍)|想让|吸引|引导|发到|用于|有(?:照片|图片|素材))/.test(text)) return '';
    if (closingCue.test(text) || /^(?:每[盒袋斤件杯份个]|售价|价格|特价|仅需|只要|[¥￥]?\d+(?:\.\d+)?\s*(?:元|块|克|公斤|斤|折|毫升|秒))/.test(text)) return '';
    if (!explicit && visualCue.test(text) && !/(?:制作|拍摄|过程|服务)$/.test(text)) return '';
    const extra = /^(.+?)(\s*(?:每[盒袋斤件杯份个]|售价|价格|特价|仅需|只要|卖)?\s*[¥￥]?\d+(?:\.\d+)?\s*(?:元|块|克|公斤|斤|毫升).*)$/.exec(text);
    if (extra) { text = extra[1].trim(); add(values,'focus',extra[2]); }
    if (text.length>48) return '';
    if (when) add(values,'requirements',when[1]);
    const arrival = /^((?:今天|刚刚|刚|新)?(?:刚到|新到|到店|上新|上架|到货)(?:的|了?一批|了?一款))(.+)$/.exec(text);
    if (arrival) { add(values,'focus',text); text=arrival[2]; }
    if(/开箱$/.test(text)&&text.length>2){ text=text.slice(0,-2);add(values,'visual','中段拍开箱过程'); }
    return text;
  }

  function collect(input) {
    const values = {}, ratios=[];
    let active = '';
    const content=spokenInput(input)
      .replace(/\s+(?=先拍|开头|片尾|结尾|主推|卖点|补充要求)/g,'，');
    for (let text of content.split(/[。！？；，、,;\n!?]+/).map(s=>s.trim()).filter(Boolean)) {
      if (/^(?:(?:我|我们)?(?:想|要|打算|希望)|帮我|请|先|试试|一下|我的店|拍摄|做|拍|制作|生成|门店的|店里的|本店的|一[条个段]|新|短视频|视频|宣传片|推广|宣传|广告|引流|吧|可以吗|怎么拍|不知道|\s)+$/.test(text)) continue;
      text=text.replace(/^(?:(?:我|我们)?(?:想要|想|希望)|主要是|就想|只想|只要)\s*(?=主要卖点|突出|强调|主打|重点)/,'');
      text=extractPrice(text,values);
      if(!text)continue;
      const positive = !/不要|不用|别拍|别用|不想|去掉|取消/.test(text);
      if (positive) {
        const duration = /(?:^|[^\d.])(\d+)\s*秒(?:钟)?/.exec(text);
        if (duration) {
          values.seconds=Number(duration[1]);
          text=text.replace(/(?:(?:视频|总长|时长|长度|时间)?(?:改成|改为|调整为|换成|缩短到|延长到|控制在|做成|剪成|做|剪|大概|约|[:：])?)\s*\d{1,3}\s*秒(?:钟)?(?:以内|左右)?(?:的)?/,'').trim();
        }
        const formats=ratiosOf(text);
        if (formats.length) {
          ratios.push(...formats);
          text=text.replace(ratioPattern,'').replace(/(?:视频)?(?:比例|尺寸|画幅|宽高比)(?:是|[:：])?/g,'').trim()
            .replace(/(?:改成|改为|调整为|换成|做成|要)$/,'');
        }
        if((duration||formats.length)&&/^(?:请|麻烦|帮我|给我|我要|我想|想|要|再|把|将|它|这条|这个|的|短?视频|片子|画面|时长|时间|改成|改为|调整为|换成|一下|吧|\s)+$/.test(text))continue;
        const methods=[
          ['avatar', /数字店员|卡通店员|卡通(?:数字人|讲解)/],
          ['speaker', /数字人(?:主播)?|真人形象(?:口播|出镜)|数字主播|(?:克隆|使用|采用|用|换成|改成)(?:我自己|我本人|自己|本人|我)的?(?:声音|嗓音|音色)/g],
          ['photo', /(?:用|拿|把|手头有|手上有|只有|现有的)[^。]{0,8}(?:照片|图片)|照片成片|图生视频|(?:照片|图片)做视频/],
          ['shoot', /智能成片|模板跟拍|跟着拍|直接实拍|用实拍|我要实拍|想实拍/]
        ];
        for(const [key,pattern] of methods) if(pattern.test(text)){
          values.method=key;
          text=text.replace(pattern,'').trim();
          text=text.replace(/^(?:(?:请|帮我|我想|我要|想|拍|要|让|改成|换成|改用|用|来)\s*)*(?:播报|口播|配音|讲解|介绍|宣传)(?:一下)?(?=.)/,'介绍');
          break;
        }
        const mt=/(?:(?:发到?|上架|上传|发布|用在|用于|改成|换成|改为|切换到)\s*)?美团(?:商品视频|视频|详情页)?(?:上架|发布|播放|展示)?/;
        const tv=/(?:(?:改成|换成|改为|切换到|用在|用于|放在|在)\s*)?(?:门店(?:屏幕?|电视|轮播)|店里(?:的)?(?:屏幕|电视)|店内(?:屏幕|大屏))(?:上)?(?:循环播放|播放|播出|轮播|展示)?/;
        if(mt.test(text)){ values.channel='mt'; text=text.replace(mt,'').trim(); }
        else if(tv.test(text)){ values.channel='tv'; text=text.replace(tv,'').trim(); }
        if(!text||/^(?:短?视频|短片|时长|总长|用|换|切换|改|做|调|调整|成|为|到|也|要|和|与|都|再|加|个|吧|给我|帮我|我想|请|的|版|版本|以及|或者|分别|同时|输出|[+、\s])+$/.test(text)) continue;
        if((values.channel||values.method)&&/^(?:播放|播出|轮播|上架|展示|口播|出镜|配音|播报|讲解|介绍|克隆|发布|用|改成|改为|换成|改用|换用|我想|我要|帮我|麻烦|制作|视频|短片|想|请|给|让|要|来|做|个|一下|吧|的|\s)+$/.test(text))continue;
        if (openingCue.test(text)) {
          if (/特写|细节|近景|切面|切开|果肉/.test(text)) values.openingShot='detail';
          else if (/全貌|远景|全景|整体|整盒|整盘|整份|整个商品/.test(text)) values.openingShot='wide';
          else if (/场景|门头|环境|现场|服务过程|店面/.test(text)) values.openingShot='scene';
        }
      }
      text=text.replace(/^(?:把|请把|麻烦把)(?=(?:主题|主推|商品|产品|服务|活动|卖点|重点|画面|风格|片尾|结尾|收尾|开头))/,'');
      const label=labels.find(([,pattern])=>pattern.test(text));
      if(label){
        const [key,pattern]=label;
        const value=text.replace(pattern,'').trim();
        if(key==='concern'&&/^.{1,4}(?:和|以及|还有|及).{1,4}$/.test(value))
          value.split(/和|以及|还有|及/).forEach(s=>add(values,key,s));
        else add(values,key,key==='closing'?value.replace(/^(?:要)?(?:加|说|放)(?:上)?一句\s*/,''):value);
        active=key==='subject'?'focus':key;
        continue;
      }
      if (/^(?:我们|我)(?:是(?:一家|做)|有一家|开了?(?:一家)?|经营)/.test(text) && /店|档口/.test(text)) {
        add(values,'requirements',text);continue;
      }
      const subject=subjectOf(text,values,!draft.subject&&!values.subject&&!active);
      if(subject){ add(values,'subject',subject); active='focus'; continue; }
      if (closingCue.test(text)) active='closing';
      else if (openingCue.test(text)||visualCue.test(text)) active='visual';
      else if (/^(?:每[盒袋斤件杯份个]|售价|价格|特价|仅需|只要|[¥￥]?\d+(?:\.\d+)?\s*(?:元|块|克|公斤|斤|折|毫升))/.test(text)) active='focus';
      else if (!active && !draft.subject && !values.subject) continue;
      else if (!active) active='requirements';
      add(values,active,text);
    }
    if(ratios.length)add(values,'visual','画幅 '+[...new Set(ratios)].join(' 和 '));
    return values;
  }

  function shotIdeas() {
    const name=draft.subject;
    if(draft.materialHint==='still'){
      const close=draft.goal==='visit'?'回到全图，放一句到店提示':'回到全图，带上商品或服务名';
      const shots=['用现有照片展示'+name+'的全貌','从照片里放大能看清的细节',close];
      return draft.openingShot==='detail'?[shots[1],shots[0],shots[2]]:shots;
    }
    let frames=['拍清'+name+'的全貌','靠近拍一个能看出特点的细节','拍使用或交付的画面'];
    if(/草莓|水果|橙|葡萄|蓝莓|苹果|西瓜|鲜果|桃子/.test(name)) frames=['拍一整份'+name,'靠近拍果实的颜色和纹理','拍称重或装盒的过程'];
    else if(/奶茶|果茶|咖啡|饮品|果汁|饮料/.test(name)) frames=['正面拍一杯'+name,'靠近拍杯中的颜色和质地','拍递出饮品的动作'];
    else if(/菜|鱼|肉|饭|面条|拉面|午餐|晚餐|火锅|烧烤|蛋糕|甜品|面包|小吃|汉堡/.test(name)) frames=['拍一整份'+name,'用近景拍食材或制作过程','拍上桌或打包的动作'];
    else if(/衣|裙|裤|外套|鞋|衫/.test(name)) frames=['拍清'+name+'的整体款式','靠近拍材质和走线','换个角度拍穿搭效果'];
    else if(/洗车|养护|清洗|清洁|保养|服务|维修|理发|美甲|美容/.test(name)) frames=['拍'+name+'开始前的场景','拍清关键操作的手部动作','回到同一角度展示完成后的样子'];
    else if(/活动|大促|促销|开业|店庆/.test(name)) frames=['拍清门头和活动现场','拍参与活动的商品或服务','拍清现场的活动说明'];
    if(draft.openingShot==='detail')frames=[frames[1],frames[0],frames[2]];
    if(draft.openingShot==='scene')frames=['拍门头或店内环境',frames[0],frames[1]];
    for (const line of draft.visual.split('，')) {
      const position=openingCue.test(line)?0:/中段|中间|再拍|接着拍|第二镜/.test(line)?1:/最后拍|片尾拍|结尾拍|第三镜/.test(line)?2:-1;
      if(position<0 || /不要|别拍/.test(line))continue;
      const action=line.replace(/^(?:把|改)?(?:第一镜头?|开头|开场|中段|中间|片尾|结尾|最后|接着|再|先)(?:改为|改成|换成|用|看|给|[:：])?先?/,'').trim();
      if(/^(?:拍)?(?:特写|细节|近景)$/.test(action)&&draft.openingShot==='detail'){
        frames[position]='拍特写，'+frames[position];
      }else if(action)frames[position]=/^(?:拍|展示|对准|从|用|切到)/.test(action)?action:'拍'+action;
    }
    if(/^(?:拍|展示|对准|用|切到)/.test(draft.closing))frames[2]=draft.closing;
    else if(/到店|进店|来店|门头/.test(draft.closing))frames[2]='拍清门头和入口，方便顾客认店';
    if(/(?:不要|别|不用|不想)(?:再)?拍(?:摄)?(?:到)?(?:店里|门店|门头|店面|入口)/.test(draft.visual)){
      const alternatives=['从正面拍清'+name,'用近景展示'+name+'的细节','用清楚的实物画面收尾'];
      frames=frames.map((shot,index)=>/店内|门头|入口|店里|认店|店面/.test(shot)?alternatives[index]:shot);
    }
    return frames.map(s=>s.length>42?s.slice(0,41)+'…':s);
  }

  function summary() {
    const shots=shotIdeas(), ratios=ratiosOf(draft.visual);
    const visual=draft.visual||'用本店实拍，镜头保持平稳。';
    const closing=draft.closing||'用商品或服务名称简洁收尾。';
    const focus=draft.focus||'让顾客看清商品或服务的实际内容。';
    const price=draft.price?'店内价｜'+draft.price+' 元'+(draft.priceUnit?' / '+draft.priceUnit:''):'';
    const seconds=draft.seconds||Number(context.duration)||10;
    const platform={mt:'美团',tv:'门店屏幕'}[draft.channel]||context.platformLabel;
    const use=platform?'用于'+platform:'';
    const store=context.storeName?'为「'+context.storeName+'」':'';
    const industry=context.industry?'店铺行业为'+context.industry+'。':'';
    const advice='分镜建议｜'+shots.map((s,i)=>(i+1)+'. '+s).join('；');
    const direction=[
      '主推 '+draft.subject+' · '+[use, seconds+' 秒'].filter(Boolean).join(' · '),
      price,
      '想让顾客记住的内容｜'+focus,
      draft.concern?'顾客关心的问题｜'+draft.concern:'',
      '画面与风格｜'+visual, advice,
      '片尾｜'+closing,
      draft.requirements?'补充要求｜'+draft.requirements:''
    ].filter(Boolean).join('\n');
    const prompt=[
      store+'制作一条'+seconds+' 秒的宣传短视频'+(use?'，'+use:'')+'。主推「'+draft.subject+'」。'+industry,
      draft.method==='avatar'?'数字店员在商品旁讲解，不遮挡商品、字幕或价格。':'',
      price,'内容重点｜'+focus,
      draft.concern?'顾客关心的问题｜'+draft.concern+'。用已确认的信息回应。':'',
      '画面与剪辑｜'+visual, advice,
      '片尾安排｜'+closing,
      draft.requirements?'补充要求｜'+draft.requirements:'',
      '使用商家自有或已授权的素材，保留商品的实际外观。字幕简洁易读，价格、规格、优惠和行动引导以商家确认的信息为准。'
    ].filter(Boolean).join('\n');
    if(manualPrompt!==null&&defaultPrompt&&defaultPrompt!==prompt)manualPrompt=mergeMerchantPrompt(defaultPrompt,manualPrompt,prompt);
    defaultPrompt=prompt;
    return {...draft,direction,prompt:manualPrompt??prompt,seconds,shots,ratios};
  }

  function mergeVisual(previous,lines) {
    let parts=previous.split('，').filter(Boolean);
    for(const line of lines){
      const slot=[openingCue,/中段|中间|接着拍|再拍/,ratioPattern,/暖色|冷色|色调|偏暖|暖一点|冷一点/,/快剪|慢动作|节奏|快一点|慢一点/,/推近|拉远|固定机位|保持不动/]
        .find(pattern=>line.search(pattern)>=0);
      if(slot)parts=parts.filter(s=>s.search(slot)<0);
      if(!parts.includes(line))parts.push(line);
    }
    return parts.join('，');
  }

  function reply(input, awaiting, interpretation) {
    const text=String(input??'').trim();
    const plain=text.replace(/[\s。！!？?]+$/g,'');
    const intent=videoGuideIntent(text)||(['ready','alternate'].includes(interpretation?.intent)?interpretation.intent:'');
    if(intent==='voice'||intent==='video')return {text:opening,brief,unchanged:true,intent};
    if(intent==='ready')return {text:opening,brief,unchanged:true,intent};
    if(intent==='alternate'){
      if(!draft.subject)return {text:'先告诉我想宣传哪样商品、服务或活动，我再给你换个拍法。',brief,unchanged:true};
      const openings=['wide','detail','scene'];
      const active=draft.openingShot || (openingCue.test(draft.visual)&&/出锅|出餐|上桌|现场|使用过程/.test(draft.visual)?'scene':'wide');
      draft.openingShot=openings[(openings.indexOf(active)+1)%openings.length];
      draft.visual=draft.visual.split('，').filter(line=>{
        if(/不要|别拍|不用/.test(line))return true;
        if(openingCue.test(line))return false;
        return draft.openingShot!=='detail'||! /^(?:再|接着|中段)?拍(?:产品|制作|食材)?(?:细节|过程|特写)$/.test(line);
      }).join('，');
      brief=summary();
      return {text:'换个开头试试。',brief,intent};
    }
    if(vagueVideoFeedback(plain)){
      return {text:draft.subject?'哪一处想换掉？可以告诉我想换开头、改文案，还是换一种拍法。':
        '你希望顾客看完记住什么？告诉我想宣传的内容，我再按你的想法安排。',brief,unchanged:true};
    }
    const navigation=/^(?:上一步|返回上一步|下一步|分步调整|完成调整|返回方案|查看方案)$/.test(plain);
    if(navigation)return {text:brief?'可以继续调整制作方案。':opening,brief,command:plain};
    const confirm=/^(?:好|好的|行|可以|确认|没问题|不用改|继续|跳过|暂时不填|没有|没要求|都可以|随便|你来定|就这样|(?:直接|先|帮我)?(?:总结(?:一下)?|生成(?:最终)?提示词|整理(?:一下)?|看看(?:视频方向|提示词)|出提示词))$/.test(plain);
    if(!plain||confirm||plain===draft.subject){
      if(draft.subject)brief=summary();
      return {text:brief?'方案已整理好，可以继续选素材。':opening,brief};
    }
    const goal=videoBusinessGoal(text)||(!draft.subject&&['visit','buy','ask'].includes(interpretation?.intent)?interpretation.intent:'');
    const hasExplicitSubject=/(?:主推|想推|想介绍|想宣传|推广|主题|新品是|推广的是)(?!一下|点|本店(?:$|[。，])|新品(?:$|[。，]))[^，。！？,!?]+/.test(plain);
    if(!draft.subject&&goal&&!hasExplicitSubject&&(/客人不多|没什么客人|客流少|招揽|拉客|引流|提高销量|多些预约/.test(plain)||goal===interpretation?.intent)){
      draft.goal=goal;
      return {text:goal==='visit'?'那我们就做一条让人想来店里看看的视频。你店里现在最想推哪样？说个菜名、商品名或服务名就行。':
        '先挑一个最想推广的商品或服务。你这次想让顾客了解哪样？',brief:null,intent:'subject'};
    }
    const photoOnly=/(?:只有|就有|仅有|就一张|就几张|只拍了|手上有|我有|^有|只有现成的).{0,10}(?:照(?:片)?|成品图|商品图|图片)/.test(plain);
    const videoOnly=/(?:只有|就有|仅有|就一段|只拍了|手上有|我有|^有).{0,10}(?:视频|实拍片段|录像)/.test(plain);
    const noMedia=/(?:什么都没拍|还没拍|没有素材|没素材|什么素材都没有|手上没有照片|没有照片也没有视频)/.test(plain);
    const materialHint=photoOnly?'still':videoOnly?'video':noMedia?'none':'';
    if(draft.subject&&materialHint&&!hasExplicitSubject&&!/改成|改为|换成|\d+秒/.test(plain)){
      draft.materialHint=materialHint;
      if(materialHint==='still')draft.method='photo';
      if(materialHint==='video')draft.method='shoot';
      brief=summary();
      return {text:'可以从已有素材开始。',brief,intent:'materials'};
    }
    const additions=collect(text);
    const quote=interpretation?.quote;
    if(typeof quote==='string'&&quote&&text.includes(quote)){
      if(interpretation.intent==='subject'&&!draft.subject&&quote.length<=48){
        additions.subject=[quote];
        if(!hasExplicitSubject)delete additions.requirements;
      }
      if(interpretation.intent==='focus'&&awaiting==='focus'&&!additions.subject&&!additions.closing&&quote.length<=36){
        additions.focus=[quote];
        delete additions.requirements;
      }
    }
    if(goal)additions.goal=goal;
    if(materialHint)additions.materialHint=materialHint;
    if(awaiting==='focus'&&draft.subject&&additions.requirements&&
       Object.keys(additions).every(key=>key==='requirements')&&plain.length<=36&&
       !/[?？]|^(?:怎么|如何|我想|请|能否|要不要|能不能|给我|帮我)/.test(plain)){
      additions.focus=[plain.replace(/^(?:卖点是|它比较|这个比较|主要是)/,'')];
      delete additions.requirements;
    }
    if(additions.seconds!=null && (additions.seconds<3||additions.seconds>90)){
      return {text:'时长可选 3 到 90 秒，请调整后再发送。',brief,error:true};
    }
    const details={...draft};
    if(additions.subject && additions.subject.join('，')!==draft.subject && draft.subject){
      details.concern=details.focus=details.closing=details.requirements='';
      details.visual=details.openingShot='';
      details.price=details.priceUnit='';
    }
    if(additions.price!==undefined){
      details.price=additions.price;
      details.priceUnit=additions.priceUnit||details.priceUnit;
      // Older chats could keep the old amount embedded in either field.
      for(const k of ['focus','requirements']){
        details[k]=details[k].split('，').map(line=>extractPrice(line,{})).filter(Boolean).join('，');
      }
    }
    for(const key of ['seconds','method','channel','openingShot','goal','materialHint']) if(additions[key])details[key]=additions[key];
    const more=/^(?:再|还想|另外|同时)?(?:加(?:上|入|一点)|补充|补上|还要|也要)/.test(text);
    for(const key of fields){
      const lines=additions[key];
      if(!lines)continue;
      if(key==='visual'){details.visual=mergeVisual(details.visual,lines);continue}
      const append=key!=='subject' && details[key] && (key==='requirements'||more||lines.every(s=>/^(?:再|也|还|保留|不要|别)/.test(s)));
      details[key]=[...new Set([...(append?[details[key]]:[]),...lines])].join('，');
    }
    if(fields.reduce((n,key)=>n+details[key].length,0)>3000)
      return {text:'内容有些长，请把这次补充简化成几句话。',brief,error:true};
    Object.assign(draft,details);
    if(!draft.subject)return {text:draft.method==='speaker'?'已选数字主播。想介绍什么商品、服务或活动？':opening,brief:null};
    if(!draft.seconds)draft.seconds=Number(context.duration)||10;
    const refreshed=Boolean(brief);
    brief=summary();
    const changed=Object.keys(additions).length>0;
    return {text:refreshed?(changed?'已更新方案。':'还可以告诉我想改哪段画面、讲什么卖点，或准备在哪里播放。'):
      '已为「'+draft.subject+'」安排了三个镜头。',brief,unchanged:refreshed&&!changed};
  }

  function recommend(plan={}) {
    const subject=(plan.subject||'').trim();
    if(!draft.subject&&!subject)return {text:opening,brief};
    const matches=!draft.subject||!subject||draft.subject.replace(/\s/g,'')===subject.replace(/\s/g,'');
    if(!draft.subject)draft.subject=subject;
    const suggested={
      focus:matches?plan.focus:'',concern:matches?plan.concern:'',
      price:matches?plan.price:'',priceUnit:matches?plan.priceUnit:'',
      visual:matches?plan.visual||plan.fallbackVisual:plan.fallbackVisual,
      closing:matches?plan.closing:'', seconds:plan.seconds, method:plan.method,
      openingShot:draft.visual&&draft.visual!==recommendation.visual?'':plan.openingShot
    };
    for(const [key,value] of Object.entries(suggested)){
      if(draft[key]&&draft[key]!==recommendation[key])continue;
      draft[key]=value||(key==='seconds'?0:'');
      recommendation[key]=draft[key];
    }
    brief=summary();
    return {text:'已按这套拍法安排好三个镜头。',brief};
  }

  function sync(changes) {
    Object.assign(draft,changes);
    draft.requirements=cleanVideoRequirements(draft.requirements);
    brief=draft.subject?summary():null;
    return brief;
  }
  if(saved){
    Object.assign(draft,saved.draft);
    draft.requirements=cleanVideoRequirements(draft.requirements);
    Object.assign(recommendation,saved.recommendation);
    if(draft.subject)brief=summary();
  }
  function saveState() {
    return {context,manualPrompt,draft:{...draft},recommendation:{...recommendation},answered:fields.filter(key=>draft[key]),brief};
  }
  return {opening,reply,recommend,sync,saveState,editPrompt,hasCustomPrompt:()=>manualPrompt!==null,snapshot:()=>({...draft}),currentBrief:()=>brief};
}

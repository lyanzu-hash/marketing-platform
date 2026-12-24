"""Embed independent merchant stores in the standalone desktop and phone editors."""
import argparse
from pathlib import Path


STORE_CODE = r"""
// IDs 0 through 4 are the original per-industry workspaces. Keep existing
// records and media there, even if their owners renamed the example shops.
let activeStoreId = -1;

function currentStoreState() {
  return {industry:sector, shop, items, queues, worklist, sel, mtRatio, edRes, res, device, route, mode};
}

function openStoreState(storeId, stored) {
  activeStoreId = storeId;
  sector = stored.industry ?? storeId;
  profile = types[sector];
  tags = profile.tags;
  seed = profile.seed;
  ({shop, items, queues, worklist, sel, mtRatio, edRes, res, device, route, mode} = stored);
}

function storeOptions() {
  const options = types.map((type, industry) => ({
    id:industry, industry, name:industry === activeStoreId ? shop : shelf.get(industry)?.shop || type.name
  }));
  for (const [id, stored] of shelf) {
    if (id >= types.length) {
      options.push({id, industry:stored.industry, name:id === activeStoreId ? shop : stored.shop});
    }
  }
  return options;
}

function storeByName(industry, name) {
  return storeOptions().find(entry => entry.industry === industry && entry.name === name);
}

function nameTaken(name) {
  const entry = storeByName(sector, name);
  return entry && entry.id !== activeStoreId;
}

function newStoreId() {
  let id = types.length;
  while (shelf.has(id)) id++;
  return id;
}

function changeSector(storeId, industry = storeId, name = '') {
  if (storeId === activeStoreId) return;
  homeVideoChat = null;
  pendingListing = null;
  if (activeStoreId >= 0) {
    pauseMovie();
    endRemote();
    shelf.set(activeStoreId, currentStoreState());
  }
  step = shot = mtTab = 0;
  editOpen = dirty = false;
  nextMaking = 'shoot';
  live = null;
  if (shelf.has(storeId)) {
    openStoreState(storeId, shelf.get(storeId));
  } else {
    const type = types[industry];
    const stored = {
      industry, shop:name || type.name, items:[], queues:[], worklist:[], sel:0, mtRatio:'16:9',
      edRes:'1280x720', res:'1280x720', device:'', route:type.route, mode:'mt'
    };
    shelf.set(storeId, stored);
    openStoreState(storeId, stored);
    if (storeId < types.length) {
      seed.forEach((_, i) => {
        const k = sampleIndex(sector, i);
        const draft = putMedia(sampleAssets[k], pics[k], false, '', i);
        queues.push(snap(draft));
        addRecord(draft, i === 0 ? 'mt' : 'tv', '1280x720', '示例作品');
      });
    }
  }
  page = 'edit';
  render();
  window.scrollTo(0, 0);
}

function createStore() {
  const name = val('ownName');
  if (!name) return $('#ownName').focus();
  const industry = $('#chooseType').selectedIndex;
  if (storeByName(industry, name)) {
    $('#ownError').textContent = '同一行业已有该店名，请改名或从「切换门店」进入。';
    return $('#ownName').focus();
  }
  modal.close();
  changeSector(newStoreId(), industry, name);
  go('home');
  toast('已创建门店，可以上传实拍或选择行业模板。');
}

function storeCards() {
  const options = storeOptions();
  const own = options.filter(entry => entry.id >= types.length || entry.name !== types[entry.industry].name);
  const samples = options.filter(entry => !own.includes(entry));
  const card = ({id, industry, name}) => {
    const image = id < 4 && name === types[industry].name
      ? '<img class="thumb" alt="" src="'+sampleAssets[industry*3]+'">' : I('shop');
    const description = types[industry].label + (id === activeStoreId ? ' · 当前门店' : '');
    return B('enterStore:'+id, image+'<div class="grow"><b>'+esc(name)+'</b><p>'+description+'</p></div>'+I('next'), '', 'entry storepick');
  };
  return own.map(card).join('') + (samples.length ? '<small>行业示例</small>'+samples.map(card).join('') : '');
}
"""

NEW_SHOP = r"""
function newShop() {
  const reminder = live ? '切换门店将停止当前投屏。' : '';
  pop('创建我的门店',
    field('ownName','店名','maxlength="12" placeholder="填你店里的招牌名"')+
    choice('chooseType','门店做什么生意',types.map(v=>v.label),profile.label)+
    note('新门店单独保存实拍、商品、作品和播放列表。'+reminder)+
    '<small id="ownError" role="alert" style="color:#a53318"></small>'+
    B('ownSave','创建门店','check','primary wide'));
}
"""


def integrate(html):
    if 'function currentStoreState()' in html:
        return html

    def replace(source, target):
        nonlocal html
        if source not in html:
            raise ValueError(f'Missing integration anchor: {source[:100]}')
        html = html.replace(source, target)

    def span(start, end, target):
        nonlocal html
        first = html.index(start)
        last = html.index(end, first + 1)
        html = html[:first] + target.strip() + '\n' + html[last:]

    span('function changeSector(v){', "let page='edit',mode=", STORE_CODE)
    span('const storeCards=()=>', 'function homeMenu()', '')
    span('function newShop(){', 'function toEditor(', NEW_SHOP)
    span("case 'ownSave':", "case 'originAlbum':", "case 'ownSave':createStore();break;")
    replace("const sectorBar=()=>", "const sectorBar=()=>activeStoreId>=types.length?B('selectStore',profile.label+' · 切换门店','shop','link tiny'):")
    replace('i!==sector&&live', 'i!==activeStoreId&&live')
    replace('live&&i!==sector', 'live&&i!==activeStoreId')
    replace('branch:sector', 'branch:activeStoreId')
    replace('branch===sector', 'branch===activeStoreId')
    replace('branch !== sector', 'branch !== activeStoreId')
    replace('branch === sector', 'branch === activeStoreId')
    replace('first=items.length,branch=sector', 'first=items.length,branch=activeStoreId')
    replace('if(sector!==branch||', 'if(activeStoreId!==branch||')
    replace('JSON.stringify([sector, shop, item?.id', 'JSON.stringify([activeStoreId, shop, item?.id')
    replace("let id=sector+':'+route;", "let id=activeStoreId+':'+route;")
    replace('const primary=route===profile.route&&sector!==4;', 'const primary=activeStoreId<types.length&&route===profile.route&&sector!==4;')
    replace("if(!s)return $('#shopName').focus();shop=s;", "if(!s)return $('#shopName').focus();if(nameTaken(s))return toast('本行业已有该店名，请换一个名字');shop=s;")
    replace("Object.assign(s,{code:val('shopCode')", "if(nameTaken(val('businessName')))return mtError('本行业已有该店名，请换一个名字');\n  Object.assign(s,{code:val('shopCode')")
    replace('切换示例门店', '切换门店')
    replace('演示店名', '门店名称')
    replace('仅修改此页店名。', '修改当前门店名称。')
    replace('手动建档只保存在当前页面，不会修改美团商品和库存。', '手动建档保存在此浏览器中的当前门店。美团商品和库存请在商家后台维护。')
    replace('适用于鲜花、美业、家政、维修等门店。填写自己的名称、卖点、计价单位和服务条件。', "先选一张照片或一段视频，再填写'+itemLabel()+'名称和顾客关心的细节。")
    replace("if (doc.sector!==sector) changeSector(doc.sector);", """const destination = storeByName(doc.sector, doc.shop);
      changeSector(destination?.id ?? newStoreId(), doc.sector, doc.shop);""")
    replace('shop=doc.shop; route=doc.route;', 'route=doc.route;')
    span('const oldShop=doc.sector===sector', 'pending={doc,files};', """const destination = storeByName(doc.sector, doc.shop);
      const sameStore = destination?.id === activeStoreId;
      const stop = !sameStore && live;""")
    replace('if (oldShop===doc.shop && !stop)', 'if (sameStore)')
    replace("if (oldShop!==doc.shop) warnings.push('店名将从“'+esc(oldShop)+'”改为“'+esc(doc.shop)+'”。');", "warnings.push(destination ? '将切换到工程包对应的门店，并在该店添加草稿。' : '将按工程包中的店名新建独立门店，并在该店添加草稿。');")
    replace('切换行业会关闭正在播放的演示屏。', '切换门店会关闭正在播放的演示屏。')
    return html


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('html', nargs='+', type=Path)
    args = parser.parse_args()
    result = {file: integrate(file.read_text(encoding='utf-8')) for file in args.html}
    for file, html in result.items():
        file.write_bytes(html.encode('utf-8'))

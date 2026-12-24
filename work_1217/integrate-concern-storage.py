"""Preserve ordered customer questions in .cmvideo files and saved works."""


def integrate(text: str) -> str:
    def replace(old: str, new: str) -> None:
        nonlocal text
        if new in text:
            return
        if text.count(old) != 1:
            raise ValueError(f"Unexpected project/works anchor: {old[:80]}")
        text = text.replace(old, new)

    # Both collect() and verify() derive their fields from this list. v1 files
    # that predate multi-selection may have only ask/answer, or neither.
    replace("const optionalFields=['ask','answer','customerConcern',",
            "const optionalFields=['ask','answer','customerConcern','concerns',")
    replace("    need((!allows(d,'ask') || integer(d.ask,0,asks[doc.sector].length-1)) &&",
            """    if (allows(d,'concerns')) {
      need(Array.isArray(d.concerns) && d.concerns.length<=3, '顾客关注点的数量（最多三项）');
      for (const row of d.concerns) {
        need(shape(row,['ask','custom','answer']) &&
          integer(row.ask,0,asks[doc.sector].length-1) &&
          textOK(row.custom,80) && textOK(row.answer,36), '顾客关注点和对应回答');
      }
    }
    need((!allows(d,'ask') || integer(d.ask,0,asks[doc.sector].length-1)) &&""")

    # Preserve the existing work key so a legacy work is not duplicated just
    # because its single answer was migrated. Compare rows in display order.
    replace("function addRecord(d,channel,r,status){",
            """function sameWorkConcerns(left,right){
 const rows=d=>Array.isArray(d.concerns)?d.concerns:
   [{ask:easyIndex(d),custom:d.customerConcern||'',answer:d.answer||''}];
 const a=rows(left),b=rows(right);
 return a.length===b.length && a.every((row,i)=>
   row.ask===b[i].ask && row.custom===b[i].custom && row.answer===b[i].answer);
}
function addRecord(d,channel,r,status){""")
    replace('const old=worklist.find(v=>v.key===key);',
            'const old=worklist.find(v=>v.key===key&&sameWorkConcerns(v.d,data));')
    replace('let j=items.findIndex(x=>x.remixGroup===v.d.remixGroup',
            'let j=items.findIndex(x=>sameWorkConcerns(x,v.d)&&x.remixGroup===v.d.remixGroup')
    # The main document holds the preview size. Store any additional sizes
    # together, then reconstruct the per-item settings when opening the file.
    replace("    const doc = {version:1,sector,shop,route,mode,mtRatio,edRes,item,sources};",
            """    const ratios=creationOutput.selected(d);
    if(ratios.length>1)item.outputRatios=ratios;
    const doc = {version:1,sector,shop,route,mode,mtRatio,edRes,item,sources};""")
    replace("    const optional=optionalFields.filter(k=>d && allows(d,k));",
            """    const optional=optionalFields.filter(k=>d && allows(d,k));
    if(d && allows(d,'outputRatios')){
      const r=d.outputRatios;
      need(Array.isArray(r) && integer(r.length,1,4) && new Set(r).size===r.length &&
        r.includes(doc.mtRatio) && r.every(v=>allows(mtSizes,v)&&
          !(doc.route==='flash'&&v==='9:16')), '所选视频尺寸');
      optional.push('outputRatios');
    }""")
    replace("      route=doc.route; mode=doc.mode; mtRatio=doc.mtRatio; edRes=doc.edRes;",
            """      route=doc.route; mode=doc.mode; mtRatio=doc.mtRatio; edRes=doc.edRes;
      item.outputMultiple=item.outputRatios?.length>1;
      creationOutput.remember(item);""")
    return text

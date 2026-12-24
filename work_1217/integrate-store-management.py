"""Use the workspace shell for store management and the catalog."""
from base64 import b64encode
from pathlib import Path


ROOT = Path(__file__).resolve().parent


def integrate(text):
    def replace(old, new):
        nonlocal text
        if text.count(old) != 1:
            raise ValueError(f"Store management anchor changed: {old[:90]}")
        text = text.replace(old, new, 1)

    def embed(start, end, source, anchor):
        nonlocal text
        body = (ROOT / source).read_text(encoding='utf-8').rstrip()
        if source == 'store-management.js':
            image = b64encode((ROOT / 'storefront-illustration.svg').read_bytes()).decode('ascii')
            body = body.replace('/* STOREFRONT ILLUSTRATION */', 'data:image/svg+xml;base64,' + image)
        contents = start + '\n' + body + '\n' + end
        if start in text:
            first = text.index(start)
            after = text.index(end, first) + len(end)
            text = text[:first] + contents + text[after:]
        else:
            replace(anchor, contents + '\n' + anchor)

    js_start = '/* BEGIN STORE MANAGEMENT */'
    if 'creativePreferences:snap(storeCreativePreferences)' not in text:
        replace("return {industry:sector, shop, items, queues, worklist, sel, mtRatio, edRes, res, device, route, mode};",
                "return {industry:sector, shop, items, queues, worklist, sel, mtRatio, edRes, res, device, route, mode,creativePreferences:snap(storeCreativePreferences)};")
        replace("  activeStoreId = storeId;\n  sector = stored.industry",
                "  storeCreativePreferences={channel:'mt',duration:10,...stored.creativePreferences};\n  activeStoreId = storeId;\n  sector = stored.industry")
        replace("industry:shop===profile.name?'':profile.label,",
                "industry:shop===profile.name?'':profile.label,\n   duration:bound?undefined:storeCreativePreferences.duration,")
    if js_start not in text:
        first = text.index('function myShop(){pop(')
        after = text.index('\n', first)
        text = text[:first] + text[after + 1:]
        replace("page=='mt'?mtPage():library()",
                "page=='mt'?mtPage():page==='store'?storeManagementPage():page==='store-products'?storeProductsPage():library()")
        replace("const current=active?'home':reviewing?'history':page==='mt'?'profile':'';",
                "const current=active?'home':reviewing?'history':['mt','store','store-products'].includes(page)?'profile':'';")
        replace("  changeSector(newStoreId(), industry, name);\n  go('home');",
                "  const destination = ['store','store-products'].includes(page) ? 'store' : 'home';\n"
                "  changeSector(newStoreId(), industry, name);\n  go(destination);")
        replace("case 'homeConfirm':modal.close();changeSector(i);go('home');break;",
                "case 'homeConfirm':{\n"
                "   const destination = ['store','store-products'].includes(page) ? 'store' : 'home';\n"
                "   modal.close();changeSector(i);go(destination);break;\n"
                " }")
    embed(js_start, '/* END STORE MANAGEMENT */', 'store-management.js', 'function homeWords(){')
    embed('<style id="store-management-css">', '</style>', 'store-management.css', '</head>')
    return text

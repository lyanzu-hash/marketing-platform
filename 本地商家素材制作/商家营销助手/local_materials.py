"""Compose editable copy and publishable artwork using only confirmed shop data."""
import io
import re
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps, ImageFilter

from model_bridge import ModelError


def clean(value):
    if type(value) not in (str, float, int):
        return ''
    text = ' '.join(str(value).split())
    return '' if text in ('未填写', '待填写', '待补充', '待确认', '待核对', '待定', '暂无', '无', '不填写', '选填') else text


def join_unique(parts, separator=' · '):
    return separator.join(dict.fromkeys(s for s in parts if s))


def material_facts(req):
    """Share the same confirmed wording between copy, carousel and poster."""
    facts = {key: clean(value) for key, value in req['facts'].items()}
    if not facts.get('subject'):
        raise ModelError('请填写商品或服务名称')
    # The catalog can send its description as both a condition and a feature.
    feature = facts.get('selling', '')
    if (feature in (facts.get(k) for k in ('subject', 'price', 'time', 'condition', 'place', 'address', 'hours'))
            or re.search(r'^(请确认|请补充|真实展示，不虚构)|待核对|价格和活动有效期', feature)):
        feature = ''
    facts['selling'] = feature
    timing = join_unique((facts.get('time'), facts.get('condition')))
    place = facts.get('place', '')
    address = facts.get('address', '')
    if address in place:
        address = ''
    elif place in address:
        place = ''
    location = join_unique(v for v in (place, address) if v not in (facts.get('name'), facts.get('condition')))
    hours = facts.get('hours', '')
    if hours and hours not in timing and hours not in location:
        hours = hours if hours.startswith('营业时间') else '营业时间 ' + hours
    else:
        hours = ''
    return facts, timing, location, hours


def local_plan(req, rules):
    facts, timing, location, hours = material_facts(req)
    product = facts['subject']
    shop = facts.get('name')
    price = facts.get('price')
    style = req.get('style')
    price_first = style == '突出价格' and bool(price)
    offer = join_unique((price, product) if price_first else (product, price), ' ')
    selling = facts['selling']
    # Dropping punctuation or truncating a quantity would change the claim.
    tags = join_unique(('#' + word for word in (product, shop) if word and re.fullmatch(r'\w{1,16}', word)), ' ')
    edits = req.get('edits', {})
    supplied = req.get('local_copy') or {}
    revisions = req.get('local_copies', {})

    def make_copy(form):
        intro = ''
        if form == 'video' and req.get('storyboard'):
            intro = clean(req['storyboard'][0].get('voice'))
            if intro.rstrip('。！？') in offer:
                intro = ''
        if (req['platform'] == '快手' and shop and not intro and form != 'poster'
                and style != '更自然简洁' and not price_first and style != '真实细节'):
            intro = f'大家好，这里是{shop}。'
        store = join_unique((shop if shop and shop not in intro else '', location))
        detail = selling if selling and selling not in intro else ''
        if price_first:
            lines = [offer, intro, detail, timing, store]
        elif style == '真实细节' and selling:
            lines = [join_unique((product, detail), '｜'), intro, price, timing, store]
        elif form == 'poster':
            lines = [join_unique((shop, offer), '｜'), timing, location]
        elif style == '更自然简洁':
            lines = [offer, timing, join_unique((shop, location))]
        elif req['platform'] == '抖音':
            lines = [offer, intro, detail, timing, store]
        elif req['platform'] == '小红书' and not intro:
            lines = [join_unique((shop, product), '｜'), detail, price, timing, location]
        else:
            lines = [intro, offer, detail, timing, store]
        title = offer if len(offer) <= rules['title_limit'] else product
        if len(title) > rules['title_limit']:
            title = title[:rules['title_limit'] - 1] + '…'
        copy = {'title': title, 'body': join_unique([*lines, hours], '\n'), 'tags': tags}
        for source in (supplied, edits, revisions.get(form, {})):
            for key in copy:
                value = source.get(key)
                if isinstance(value, str) and (key == 'tags' or value.strip()):
                    copy[key] = value.strip()
        for key, label, limit in (('title', '标题', rules['title_limit']), ('body', '正文', rules['body_limit']),
                                  ('tags', '话题', 250)):
            if len(copy[key]) > limit:
                raise ModelError(f'{label}超过{limit}字，请精简后重试')
        return copy

    copies = {form: make_copy(form) for form in (req['formats'] or ['plain'])}
    return {**next(iter(copies.values())), 'form_copies': copies}


def fit_text(draw, text, font, size, width, lines, minimum, bold=False):
    """Prefer one readable line, then wrap without splitting prices or dates."""
    tokens = re.findall(r'(?:\d{1,2}月\d{1,2}[日号]|[¥￥]?\d[\d.,:–—/-]*'
                        r'(?:年|月|日|号|元(?:/.)?|折|%|件|盒|斤)?|[a-zA-Z]+|.)[，。！？、；）]*', text)

    def measure(pt, count):
        face = font(pt)
        if (bold and Path(face.path).name.lower() == 'msyh.ttc'
                and Path(face.path).with_name('msyhbd.ttc').is_file()):
            face = ImageFont.truetype(str(Path(face.path).with_name('msyhbd.ttc')), pt)
        length = draw.textlength(text, font=face)
        if length <= width:
            return [text], face
        if count == 1 or length > width * count:
            return None
        parts = text.split(' · ')
        if 1 < len(parts) <= count and all(draw.textlength(p, font=face) <= width for p in parts):
            return parts, face
        rows = ['']
        for token in tokens:
            if draw.textlength(rows[-1] + token, font=face) <= width:
                rows[-1] += token
            else:
                if len(rows) == count or draw.textlength(token, font=face) > width:
                    return None
                rows.append(token)
        return [row.strip() for row in rows], face

    for count, lower in ((1, max(minimum, round(.76 * size))), (lines, minimum)):
        best = measure(size, count)
        if best:
            return best
        upper = size - 1
        while lower <= upper:
            pt = (upper + lower) // 2
            result = measure(pt, count)
            if result:
                best = result
                lower = pt + 1
            else:
                upper = pt - 1
        if best:
            return best
    raise ModelError('图片上的文字过长，请精简后重试：' + text[:15] + '…')


def compose_photo(source, req, role, index, size, font):
    if source is None:
        raise ModelError('缺少用于排版的商品照片')
    facts, timing, location, hours = material_facts(req)
    shop = facts.get('name')
    subject = facts['subject']
    price = facts.get('price')
    feature = facts['selling']
    headline = clean(req.get('edits', {}).get('headline')) or subject
    details = [timing]
    palette = {
        '小红书': ('#fff6e9', '#35231e', '#b03322'),
        '抖音': ('#14252a', '#fffdf6', '#abedd7'),
        '快手': ('#fff4da', '#34271a', '#a43916'),
    }
    paper, ink, accent = palette[req['platform']]
    if role in ('info', 'poster'):
        details = [timing, location, hours]
        if role == 'info':
            headline = subject
            if index != 5 and shop:
                headline, shop = shop, subject
    elif role == 'detail':
        if index == 3:
            headline = subject
            details = [location or timing, hours]
        elif index == 4:
            headline = price or subject
            if price:
                shop = subject
            details = [timing or location]
        else:
            headline = feature if feature and len(feature) <= 22 else subject
            if headline == feature:
                shop = subject
            details = [feature if headline == subject and feature else timing or location]
        price = ''
    width, height = size
    unit = min(width, height * .85) / 1080
    pad = round(unit * 60)
    content = width - 2 * pad
    canvas = Image.new('RGB', size, paper)
    draw = ImageDraw.Draw(canvas)

    # Measure the actual glyphs first so long conditions expand the footer
    # upwards and transparent images never reveal a second copy of the text.
    def layout(items, scale):
        rows = []
        y = 0
        for value, point, color, bold, count, minimum in items:
            if not value:
                continue
            small = max(8, round(unit * minimum))
            texts, face = fit_text(draw, value, font, max(small, round(unit * point * scale)),
                                   content, count, small, bold)
            for text in texts:
                rows.append((text, y, face, color))
                bottom = draw.textbbox((0, 0), text, font=face, anchor='lt')[3]
                y += max(bottom, face.size) + round(face.size * .22)
            y += round(unit * 8)
        return rows, y

    def render(rows, top):
        for text, offset, face, color in rows:
            draw.text((pad, top + offset), text, font=face, fill=color, anchor='lt')

    def photo(area, *, extend=False):
        left, top, right, bottom = area
        bounds = (right - left, bottom - top)
        if min(bounds) < 1:
            raise ModelError('请精简标题或活动信息，为照片留出位置')
        image = source if source.mode == 'RGBA' else source.convert('RGBA')
        scale = min(bounds[0] / image.width, bounds[1] / image.height)
        scaled = image.resize(tuple(max(1, round(s * scale)) for s in image.size), Image.Resampling.LANCZOS)
        if extend and scaled.size != bounds:
            # Keep the entire foreground visible even in a wide photo slot.
            tiny = (max(1, bounds[0]//8), max(1, bounds[1]//8))
            background = ImageOps.fit(image, tiny).filter(ImageFilter.GaussianBlur(10)).resize(bounds)
            canvas.paste(background, (left, top), background)
        canvas.paste(scaled, (left + (bounds[0]-scaled.width)//2, top + (bounds[1]-scaled.height)//2), scaled)

    poster = role == 'poster'
    highlight = req.get('style') == '突出价格' and price
    header = [
        (shop if shop != headline else '', 38, accent, True, 2, 28),
        (headline, 98 if poster else 82, ink, True, 2, 40),
        (price if price != headline else '', 90 if highlight else 68, accent, True, 2, 30),
    ]
    notes = [(value, 39, ink, False, 5, 28) for value in details if value]
    for scale in (1, .85, .72):
        head, head_h = layout(header, scale)
        foot, foot_h = layout(notes, scale)
        split = pad + head_h + foot_h + pad//2
        if split <= height * .59:
            break
    else:
        raise ModelError('图片上的说明过长，请缩短标题、卖点或活动条件')
    if poster:
        render(head, pad)
        bottom = height - pad - foot_h
        if foot:
            render(foot, bottom)
            bottom -= pad//3
            draw.line((pad, bottom, width-pad, bottom), fill=accent, width=max(1, width//350))
        photo((pad, pad + head_h + pad//4, width-pad, bottom - pad//3), extend=True)
    else:
        top_image = role == 'cover' or index in (3, 5)
        top = height - split + pad if top_image else pad
        render(head, top)
        render(foot, top + head_h)
        if top_image:
            photo((0, 0, width, height - split), extend=True)
        elif role == 'info':
            draw.line((pad, split, width-pad, split), fill=accent, width=max(1,width//350))
            photo((pad, split + pad//2, width - pad, height - pad))
        else:
            photo((0, split, width, height), extend=True)
    buffer = io.BytesIO()
    canvas.save(buffer, 'PNG')
    return buffer.getvalue()

"""Explicit, temporary pairing, one invitation per browser on a trusted LAN."""
import hashlib
import hmac
import ipaddress
import os
import re
import secrets
import socket
import subprocess
import threading
import time
from http.cookies import SimpleCookie, CookieError
from http.server import ThreadingHTTPServer


_PRIVATE = tuple(ipaddress.ip_network(cidr) for cidr in ('192.168.0.0/16', '172.16.0.0/12', '10.0.0.0/8'))
PAIR_SECONDS = 300
SESSION_SECONDS = 8 * 3600


def private_ipv4(value):
    try:
        ip = ipaddress.IPv4Address(value)
    except ValueError:
        return False
    return any(ip in net for net in _PRIVATE)


def local_addresses():
    """Prefer an interface with a gateway over a disconnected virtual switch."""
    found = []
    if os.name == 'nt':
        try:
            raw = subprocess.check_output(['ipconfig'], creationflags=subprocess.CREATE_NO_WINDOW,
                                          timeout=3, stderr=subprocess.DEVNULL).decode('ascii', 'replace')
            for block in re.split(r'\r?\n(?=\S)', raw):
                ips = [ip for ip in re.findall(r'\b(?:\d+\.){3}\d+\b', block) if private_ipv4(ip)]
                matches = re.findall(r'IPv4[^\n]*?((?:\d+\.){3}\d+)', block)
                found.extend((0 if len(set(ips)) > 1 else 2, ip) for ip in matches if private_ipv4(ip))
        except (OSError, subprocess.SubprocessError):
            pass
    try:
        found.extend((1, ip) for ip in socket.gethostbyname_ex(socket.gethostname())[2] if private_ipv4(ip))
    except OSError:
        pass
    return list(dict.fromkeys(ip for _, ip in sorted(found)))


def cookies(header):
    parsed = SimpleCookie()
    try:
        parsed.load(header or '')
    except CookieError:
        return {}
    return {k: v.value for k, v in parsed.items()}


def browser_id(cookie):
    # Keep the same browser's local jobs accessible after a fresh pairing.
    return hashlib.sha256(cookie.encode('ascii')).hexdigest()


class PhoneLink:
    """One listener bound to exactly one selected address, closed on expiry."""
    def __init__(self, address, port, handler):
        self.lock = threading.Lock()
        self.closed = False
        self.sessions = {}
        self.invite()
        self.httpd = ThreadingHTTPServer((address, port), handler)
        self.httpd.phone = self
        self.url = 'http://%s:%s/' % self.httpd.server_address
        self.arm(PAIR_SECONDS)
        threading.Thread(target=self.httpd.serve_forever, args=(0.15,), daemon=True).start()

    def arm(self, seconds):
        self.deadline = time.monotonic() + seconds
        self.timer = threading.Timer(seconds, self.close, args=(self.deadline,))
        self.timer.daemon = True
        self.timer.start()

    def invite(self):
        with self.lock:
            if self.closed:
                raise ValueError('连接已关闭，请重新开启。')
            self.attempts = 0
            self.pin = f'{secrets.randbelow(100_000_000):08d}'
            self.secret = secrets.token_urlsafe(24)
            self.code_until = time.monotonic() + PAIR_SECONDS

    def close(self, deadline=None):
        with self.lock:
            if self.closed or (deadline is not None and self.deadline != deadline):
                return
            self.closed = True
            self.timer.cancel()
            self.sessions.clear()
            self.secret = self.pin = ''
        self.httpd.shutdown()
        self.httpd.server_close()

    def status(self, include_code=False):
        with self.lock:
            if self.closed:
                return {'state': 'off'}
            inviting = self.secret and time.monotonic() < self.code_until
            data = {'state': 'waiting' if inviting else 'paired', 'url': self.url, 'count':len(self.sessions),
                    'remaining': max(0, round(self.deadline - time.monotonic()))}
            if include_code and inviting:
                if self.attempts < 6:
                    data['pin'] = self.pin
                try:
                    import segno
                    data['qr'] = segno.make_qr(self.url + '#pair=' + self.secret).svg_data_uri(scale=5)
                except ImportError:
                    pass  # Manual entry also works without the optional QR renderer.
            return data

    def pair(self, code, cookie):
        with self.lock:
            if self.closed or not self.secret or time.monotonic() >= min(self.deadline,self.code_until):
                raise ValueError('连接码已失效，请在电脑上重新开启手机连接。')
            if not isinstance(code, str) or not code.isascii() or not (
                    hmac.compare_digest(code, self.secret) or
                    (self.attempts < 6 and hmac.compare_digest(code, self.pin))):
                self.attempts += 1
                if self.attempts >= 6:
                    raise ValueError('输入次数过多，请重新扫码或在电脑上重新开启连接。')
                raise ValueError('连接码不正确，请核对电脑显示的 8 位数字。')
            device = cookies(cookie).get('merchant_device', '')
            if not re.fullmatch('[A-Za-z0-9_-]{43}', device):
                device = secrets.token_urlsafe(32)
            owner = browser_id(device)
            session = secrets.token_urlsafe(32)
            if not self.sessions:
                self.timer.cancel()
                self.arm(SESSION_SECONDS)
            self.sessions[owner] = session
            self.pin = self.secret = ''
            return [f'merchant_session={session}; HttpOnly; SameSite=Strict; Path=/; Max-Age={SESSION_SECONDS}',
                    f'merchant_device={device}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000']

    def authorize(self, header):
        jar = cookies(header)
        session = jar.get('merchant_session', '')
        device = jar.get('merchant_device', '')
        if not device or not device.isascii():return None
        owner = browser_id(device)
        with self.lock:
            if (session and not self.closed and time.monotonic() < self.deadline
                    and session.isascii() and hmac.compare_digest(session, self.sessions.get(owner,''))):
                return owner
        return None


class PhoneControl:
    """Desktop-only controls. The application never advertises on startup."""
    def __init__(self, port, handler):
        self.port = port
        self.handler = handler
        self.lock = threading.Lock()
        self.link = None

    def update(self, command):
        with self.lock:
            action = command.get('action')
            if action == 'stop':
                if self.link:
                    self.link.close()
                self.link = None
            elif action == 'start':
                if self.link and not self.link.closed:
                    raise ValueError('已有手机连接，请先关闭再重新开启。')
                ip = command.get('address')
                if not private_ipv4(ip) or ip not in local_addresses():
                    raise ValueError('没有找到选中的本机局域网地址，请检查电脑网络。')
                try:
                    self.link = PhoneLink(ip, self.port, self.handler)
                except OSError:
                    raise ValueError('无法在此地址开启连接，请检查网络或更换地址。') from None
            elif action == 'invite' and self.link:
                self.link.invite()
            elif action != 'status':
                raise ValueError('未知的连接操作')
            data = self.link.status(include_code=True) if self.link else {'state': 'off'}
            if data['state'] == 'off':
                data['addresses'] = local_addresses()
            return data

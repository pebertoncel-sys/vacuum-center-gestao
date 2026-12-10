from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
portable = (root.parent / 'Vacuum-Center.html').as_uri()


class LoginSite(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path in ['/login', '/esqueci-senha']:
            self.path = '/index.html'
        super().do_GET()

    def log_message(self, *args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(LoginSite, directory=str(root / 'dist-offline'))) as server, sync_playwright() as p:
    Thread(target=server.serve_forever, daemon=True).start()
    login = f'http://127.0.0.1:{server.server_port}/login'
    browser = p.chromium.launch(channel='msedge')
    for is_portable, url in [(True, portable), (False, login)]:
        ctx = browser.new_context(offline=is_portable, viewport={'width': 390, 'height': 844})
        page = ctx.new_page()
        page.add_init_script("""document.addEventListener('animationend', event => {
          if (event.animationName === 'vc-film-exit') window.filmSeconds = event.elapsedTime;
        }, true)""")
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(url)
        film = page.get_by_role('dialog', name='Abertura Vacuum Center')
        expect(film).to_be_visible()
        page.wait_for_function("document.querySelector('.vc-film-imprint')?.naturalWidth > 0")
        expect(film.get_by_role('button', name='Pular abertura')).to_be_focused()
        replay = page.get_by_role('button', name='Rever abertura')
        expect(film).to_have_css('animation-duration', '7.3s')
        expect(film).to_have_count(0, timeout=9000)
        assert abs(page.evaluate('window.filmSeconds') - 7.3) < .001
        expect(replay).to_be_visible()
        if not is_portable:
            page.locator('input[type=email]').fill('teste@exemplo.com')
        replay.click()
        expect(film).to_be_visible()
        film.get_by_role('button', name='Ativar som da abertura').click()
        expect(film.get_by_role('button', name='Silenciar abertura')).to_be_visible()
        film.get_by_role('button', name='Silenciar abertura').click()
        page.keyboard.press('Escape')
        expect(film).to_have_count(0)
        expect(replay).to_be_focused()
        if not is_portable:
            expect(page.locator('input[type=email]')).to_have_value('teste@exemplo.com')
        page.reload()
        expect(replay).to_be_visible()
        expect(film).to_have_count(0)
        replay.click()
        film.get_by_role('button', name='Pular abertura').click()
        expect(film).to_have_count(0)
        if not is_portable:
            page.get_by_role('link', name='Esqueci minha senha').click()
            expect(page.get_by_role('heading', name='Recuperar senha')).to_be_visible()
            expect(film).to_have_count(0)
        assert not errors, errors
        ctx.close()

    reduced = browser.new_context(reduced_motion='reduce', offline=True)
    page = reduced.new_page()
    page.goto(portable)
    expect(page.get_by_role('button', name='Rever abertura')).to_be_visible()
    expect(page.locator('.vc-film')).to_have_count(0)
    page.get_by_role('button', name='Rever abertura').click()
    expect(page.locator('.vc-film-camera')).to_have_css('animation-name', 'none')
    expect(page.locator('.vc-film')).to_have_count(0)
    reduced.close()
    browser.close()
    server.shutdown()

print('Login e HTML offline: reprodução automática, celular, F5, repetição, Escape, foco e movimento reduzido OK.')


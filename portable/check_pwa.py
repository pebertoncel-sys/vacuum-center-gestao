from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys
from playwright.sync_api import sync_playwright, expect

root=Path(__file__).resolve().parents[1]/'dist-pwa'
class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass

with ThreadingHTTPServer(('127.0.0.1',0),partial(QuietServer,directory=str(root))) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever,daemon=True).start()
    url=f'http://127.0.0.1:{server.server_port}/'
    webkit='--webkit' in sys.argv
    browser=pw.webkit.launch() if webkit else pw.chromium.launch(channel='msedge')
    for device in (['iPhone 13'] if webkit else ['Pixel 7',None]):
        config=pw.devices[device].copy() if device else {}
        config.pop('default_browser_type',None)
        ctx=browser.new_context(**config,reduced_motion='reduce')
        page=ctx.new_page()
        page.goto(url)
        page.get_by_role('button',name='Instalar ou compartilhar').click()
        expect(page.get_by_text('Pronto para usar offline neste navegador.')).to_be_visible(timeout=25000)
        page.wait_for_function('!!navigator.serviceWorker.controller')
        manifest=page.evaluate("fetch('./manifest.webmanifest').then(r=>r.json())")
        assert manifest['display']=='standalone'
        assert all(page.request.get(url+i['src']).ok for i in manifest['icons'])
        page.evaluate("localStorage.setItem('pwa-test','persistente')")
        ctx.set_offline(True)
        page.close()
        page=ctx.new_page()
        page.goto(url+'#/demo/material')
        expect(page.get_by_role('heading',name='Materiais')).to_be_visible()
        expect(page.locator('tbody')).to_contain_text('Bobina PET')
        assert page.evaluate("localStorage.getItem('pwa-test')")=='persistente'
        ctx.close()
        print(device or 'Windows','offline OK',flush=True)
    browser.close()
    server.shutdown()


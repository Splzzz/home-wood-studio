import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const types = {'.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.svg':'image/svg+xml', '.webp':'image/webp', '.json':'application/json'};
const files = new Set(['/index.html','/studio.css','/favicon.svg','/public/atelier.css','/public/partner.js','/public/partner.json']);
const headers = {'X-Content-Type-Options':'nosniff','Cache-Control':'no-cache','Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"};
const missing = '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Страница не найдена — Home Wood Studio</title><link rel="stylesheet" href="/public/atelier.css"><main class="wrap"><h1>Страница не найдена</h1><p>Проверьте адрес или вернитесь <a href="/">на главную</a>.</p><a href="/studio">Открыть студию</a></main></html>';

export function makeServer({publicOrigin=process.env.PUBLIC_ORIGIN} = {}) {
  let origin;
  if (publicOrigin) {
    const url = new URL(publicOrigin);
    if (url.protocol !== 'https:' || ![url.origin,url.origin+'/'].includes(publicOrigin)) throw Error('PUBLIC_ORIGIN должен содержать только HTTPS-адрес сайта.');
    origin = url.origin;
  }
  return createServer(async (req,res) => {
    function send(status,type,body,extra={}) {
      res.writeHead(status,{...headers,'Content-Type':type,'X-Robots-Tag':'noindex',...extra});
      res.end(req.method === 'HEAD' ? undefined : body);
    }
    try {
      if (!['GET','HEAD'].includes(req.method)) return send(405,'text/plain','',{Allow:'GET, HEAD'});
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (pathname === '/studio/') return send(308,'text/plain','',{Location:'/studio'});
      if (pathname === '/robots.txt') return send(200,'text/plain; charset=utf-8', origin
        ? 'User-agent: *\nAllow: /\nSitemap: '+origin+'/sitemap.xml\n' : 'User-agent: *\nDisallow: /\n');
      if (pathname === '/sitemap.xml' && origin) return send(200,'application/xml','<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>'+origin+'/</loc></url></urlset>');
      if (pathname === '/') {
        let html = await readFile(path.join(root,'public/home.html'),'utf8');
        if (origin) html = html.replace('</head>','<link rel="canonical" href="'+origin+'/"></head>');
        return send(200,'text/html; charset=utf-8',html,origin ? {'X-Robots-Tag':'index, follow'} : {});
      }
      const file = pathname === '/studio' ? '/index.html' : pathname;
      if (!files.has(file) && !/^\/(studio|geometry)\/[a-z0-9-]+\.js$/.test(file) && !/^\/public\/[a-z0-9-]+\.webp$/.test(file))
        return send(404,'text/html; charset=utf-8',missing);
      const data = await readFile(path.join(root,file));
      send(200,types[path.extname(file)],data);
    } catch (error) {
      if (error.code === 'ENOENT') return send(404,'text/html; charset=utf-8',missing);
      send(error instanceof URIError || error instanceof TypeError ? 400 : 500,'text/plain','');
    }
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4173);
  const host = process.env.BIND_ADDRESS || '127.0.0.1';
  const server = makeServer();
  server.on('error', error => {console.error(error.message); process.exitCode=1;});
  server.listen(port,host,()=>console.log('Home Wood Studio · http://'+host+':'+server.address().port+'/'));
}

// Junta src/ em dois arquivos: a página para publicar (dist/pagina.html) e um
// arquivo único que abre direto no navegador (dist/treinador-corrida.html).
const fs = require('fs'), path = require('path');
const src = f => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8');
const [head, body] = src('app.html').split('<!--BODY-->');
const font = '<style>@font-face{font-family:"Big Shoulders";font-weight:700;font-display:swap;src:url(data:font/ttf;base64,' + fs.readFileSync(path.join(__dirname, 'src', 'fonts', 'BigShoulders-Bold.ttf')).toString('base64') + ') format("truetype")}</style>\n';
const scripts = font + '<script>\n' + src('core.js') + '\n</script>\n<script>\n' + src('ui.js') + '\n</script>\n';
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist', 'pagina.html'), head + body + scripts);
fs.writeFileSync(path.join(__dirname, 'dist', 'treinador-corrida.html'),
  '<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n<style>body{margin:0}[hidden]{display:none!important}</style>\n' +
  head + '</head>\n<body>\n' + body + scripts + '</body>\n</html>\n');
// cópia para outra pessoa usar: mesma página, sem os valores pré-preenchidos do dono
const solo = fs.readFileSync(path.join(__dirname, 'dist', 'treinador-corrida.html'), 'utf8');
fs.writeFileSync(path.join(__dirname, 'dist', 'treinador-corrida-para-compartilhar.html'), solo.replace('<body>\n', '<body>\n<script>window.__guest = true;</script>\n'));
// versão publicada como site, com login e dados na nuvem (Supabase). A chave abaixo é a chave pública do projeto; o acesso aos dados é controlado pelas regras do banco.
const cfgPath = process.env.SUPA_CFG || path.join(__dirname, 'src', 'supabase.json');
if (fs.existsSync(cfgPath)) {
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')), site = path.join(__dirname, process.env.SITE_OUT || 'docs');
  fs.mkdirSync(site, { recursive: true });
  fs.writeFileSync(path.join(site, 'index.html'),
    '<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n' +
    '<meta name="description" content="Treinador virtual de corrida: plano semanal, análise de cada treino e orientação para o próximo.">\n<meta name="theme-color" content="#0B1017">\n' +
    '<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-title" content="Treinador">\n' +
    '<link rel="manifest" href="manifest.webmanifest">\n<link rel="apple-touch-icon" href="icon-180.png">\n<link rel="icon" href="icon-192.png">\n' +
    '<style>body{margin:0}[hidden]{display:none!important}:root{padding-top:env(safe-area-inset-top,0px)}</style>\n' + head + '</head>\n<body>\n<script>window.__supa = ' + JSON.stringify({ url: cfg.url, key: cfg.key }) + ';</script>\n' + body + scripts + '</body>\n</html>\n');
  fs.writeFileSync(path.join(site, 'manifest.webmanifest'), JSON.stringify({ name: 'Treinador de Corrida', short_name: 'Treinador', lang: 'pt-BR', start_url: '.', scope: '.', display: 'standalone', background_color: '#0B1017', theme_color: '#0B1017',
    icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }] }, null, 1));
  for (const f of ['icon-180.png', 'icon-192.png', 'icon-512.png']) if (fs.existsSync(path.join(__dirname, 'src', 'icons', f))) fs.copyFileSync(path.join(__dirname, 'src', 'icons', f), path.join(site, f));
  fs.writeFileSync(path.join(site, '.nojekyll'), '');
}
console.log('ok');

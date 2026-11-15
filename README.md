# Treinador de Corrida

Treinador virtual de corrida de rua: plano de 4 semanas, importação de treinos (TCX, GPX, CSV), análise de cada treino e orientação para o próximo.

- `src/`: código do app (`core.js` lógica, `ui.js` telas, `app.html` estilos e estrutura).
- `docs/`: site publicado pelo GitHub Pages, gerado por `node build.js`.
- `tests/`: testes automáticos (`node tests/run.js` e `node tests/site.js`).

Sem dependências para instalar. Os dados de cada pessoa ficam no Supabase, protegidos por login; cada conta só lê e altera os próprios dados. `src/supabase.json` traz o endereço e a chave pública do projeto (não é segredo).

Orientação geral de treino. Não substitui avaliação médica nem profissional de saúde.

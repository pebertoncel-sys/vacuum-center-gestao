# Edição individual portátil

Execute `node portable/build.mjs` na raiz do projeto após instalar as dependências. O arquivo Vacuum-Center.html aparece na pasta acima da raiz. Basta abri-lo em um navegador moderno com IndexedDB permitido. Não há chamadas ao servidor ou migração do Supabase. Os dados ficam no perfil do navegador. Exporte o JSON em Dados e backup antes de mover o arquivo ou limpar o perfil. O backup não é criptografado.

O aplicativo de equipe mantém autenticação e permissões próprias. Ele compartilha apenas o componente do catálogo, os modelos 3D ilustrativos e as fotos com a edição individual.

## Verificação no Windows

O mesmo comando de compilação gera `dist-pwa/`, a edição instalável para iOS, Android e Windows. Sirva os arquivos dessa pasta em HTTPS na mesma origem, com o manifesto e o service worker ao lado de `index.html`. Os nomes dos arquivos de código e estilo incluem a versão do conteúdo. Publique os novos arquivos antes de substituir o service worker. A atualização entra quando as janelas da versão anterior forem fechadas.

No primeiro acesso, abra **Instalar ou compartilhar** e aguarde **Pronto para usar offline neste navegador**. No iPhone, abra o link no Safari e escolha **Compartilhar → Adicionar à Tela de Início**. Abra pelo ícone uma vez com conexão e confirme a disponibilidade offline. O Android e o Windows também oferecem instalação pelo menu do navegador. Os registros são locais. Para transferir dados do HTML portátil ou de outro aparelho, use a exportação e a restauração em **Dados e backup**.

Execute `python portable/check_pwa.py` para testar Windows e o perfil de Android. Com o WebKit do Playwright instalado, execute `python portable/check_pwa.py --webkit` para testar o perfil de iPhone.

`python portable/check.py` requer Playwright para Python e Edge. Usa um perfil temporário offline. Os modelos ilustrativos são definidos em machine.js. Para regenerar os WebP, execute `node_modules/.bin/esbuild.cmd portable/machine.js --bundle --global-name=sceneLib --outfile=portable/render.tmp.js`, seguido de `python portable/render.py`. Remova o arquivo temporário e recompile.

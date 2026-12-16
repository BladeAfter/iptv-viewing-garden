# UltraVision

Portal de streaming premium para assistir no navegador: **animes de 2026 legendados e dublados, filmes de anime, canais ao vivo** e, se você conectar seu provedor, filmes dublados, doramas e séries. Tem painel administrativo, cadastro com aprovação e controle de clientes por créditos. Sem build de front-end.

O catálogo vem de quatro lugares:

1. **AnimeFire (já conectado)** — lançamentos e catálogo atual, com episódios legendados e dublados, filmes de anime e player HLS em 480p/720p/1080p.
2. **Canais Brasil · iptv-org (já conectado)** — 380+ canais abertos brasileiros, ao vivo.
3. **Hentai Lândia (já conectado)** — hentai legendado em PT-BR, com episódios, capa e sinopse. Entra só na seção **Adulto → Hentai** (marcado como `Hentai` ou `Hentai · Sem Censura`); nunca aparece na home, nas seções normais ou na busca comum. Títulos com gênero ou nome minor-coded (colegiais, loli, shotacon etc.) ficam de fora do catálogo.
4. **Sua fonte** — link M3U ou painel Xtream (usuário/senha). O portal lê a lista, separa os itens em Animes, Filmes, Doramas, Séries e Canais, marca dublado/legendado e agrupa episódios (`S01E02`, `1x02`, `EP 12`) em temporadas.

### Animes por serviço (Netflix, Disney+, Prime Video, MAX...)

Os grupos de serviço do provedor misturam filmes, séries e animações ocidentais com anime de verdade. Além da regra por nome de grupo, o portal cruza cada título desses grupos com a base pública de animes [manami-project/anime-offline-database](https://github.com/manami-project/anime-offline-database) (`data/anime-registry.json`, ~41 mil animes, ~156 mil títulos e sinônimos) e com as categorias de anime do próprio provedor:

- título com ano conhecido: entra se bater com a base (tolerância de 1 ano para títulos distintivos);
- título sem ano: só entra se for título distintivo **e** já aparecer nas categorias de anime do provedor;
- títulos genéricos/homonimos de produções ocidentais ou live-action ficam de fora.

O item marcado continua na seção original (Filmes/Séries) e passa a aparecer também em **Animes**, com o chip do serviço (ex.: Netflix, Disney+). Na página Animes os chips mostram a contagem real por serviço.

## Painel administrativo e acessos

O portal não abre mais direto: o cliente precisa entrar com **usuário e senha criados no painel**. Três telas:

| Rota | Para quê |
|---|---|
| `/entrar` | cliente entra no portal e no app Android |
| `/cadastro` | revendedor cria um painel com email e senha (fica pendente até o admin aprovar) |
| `/painel` | admin e revendedores gerenciam clientes, créditos, adulto e conexões |

**Como funciona:**

- O admin é criado no primeiro boot. As credenciais iniciais ficam em `data/admin-inicial.txt` e também aparecem no log do servidor. Troque a senha em **Minha conta**.
- Todo painel novo começa com **5 créditos grátis** após a aprovação do admin.
- **1 crédito = 1 mês (30 dias)** de acesso para um cliente. Criar ou renovar debita os créditos do painel.
- O painel cria o cliente, define usuário/senha, tempo e se a conta tem **adulto liberado ou bloqueado**.
- Limite de **2 acessos simultâneos por cliente, sendo 1 por IP**. O terceiro IP é recusado; o mesmo IP substitui a sessão anterior.
- Cliente bloqueado, expirado ou com senha trocada perde as sessões na hora.
- A conta é espelhada em `lunyx-tv/data/accounts.json` (Xtream/M3U) com `maxConnections: 2` e a flag `adult`. O provedor também esconde categorias/streams adultos para contas sem adulto.

O admin aprova ou recusa cadastros, adiciona/define créditos, bloqueia painéis, redefine senhas e encerra conexões. O revendedor vê apenas os próprios clientes e créditos.

### Compra de créditos (Pix)

Em **Créditos**, o revendedor escolhe a quantidade e gera um pedido de compra a **R$ 3,00 por crédito**, com QR Code e Pix copia e cola no valor exato. O Pix é estático (BR Code EMV): o revendedor paga pelo app do banco e o admin confirma o recebimento em **Créditos · Pix**, onde também cadastra a chave Pix, o nome do recebedor e a cidade. Sem chave cadastrada, a compra fica desativada. Pedidos pendentes podem ser cancelados pelo revendedor; a confirmação credita o saldo do painel uma única vez e fica registrada no histórico.

## Rodar

```powershell
cd "D:\Documents\Projeto Padrão\iptv-premium"
npm start
```

Abra <http://localhost:8095>. Node 20+ e pronto, sem dependências.

No Windows também dá duplo clique em `iniciar.cmd`.

## Assistir aos lançamentos

A home já abre com os animes de 2026, as linhas de legendados/dublados e os filmes de anime mais recentes. O filtro de ano na página de cada seção monta a lista a partir do catálogo (2026, 2025, 2024...).

O player tem:

- **Áudio dublado/legendado** — quando o episódio tem as duas faixas, aparece o seletor no topo do player; a escolha fica salva.
- **Retomada automática** de onde parou e **próximo episódio**.
- **HLS** via hls.js, com o proxy do próprio portal.

## Conectar seu provedor

Em **Fontes**:

| Modo | O que preencher |
|---|---|
| Link M3U | URL completa da lista (`.../get.php?username=...&password=...&type=m3u_plus`) |
| Xtream | Host (`http://servidor:8080`), usuário e senha |
| Colar lista | O texto do arquivo `.m3u` |

Marque **"Esta lista tem só canais ao vivo"** quando for o caso — evita que canais 24h sejam tratados como filme.

O catálogo é lido uma vez e fica em cache (`data/cache/`). O botão **Sincronizar tudo** relê as fontes.

O build padrão mantém apenas versões em português do Brasil: áudio PT-BR, legenda PT-BR ou item sem idioma declarado vindo de fonte marcada com `"portuguese": true` em `data/sources.json` (a lista M3U brasileira, o AnimeFire e o Hentai Lândia já vêm marcados). Versões em outros idiomas — inclusive pt-PT — são descartadas, e títulos sem nenhuma versão PT-BR saem do catálogo. Doramas de fonte brasileira sem marca de áudio entram como legendados em PT-BR. Cada título guarda a plataforma de origem (Netflix, Prime Video, Disney+, MAX, Globoplay, Apple TV+, Star+, Viki, AnimeFire), usada nos chips de filtro, nas linhas da home e na página de cada serviço. Para publicar o catálogo completo sem esse filtro, rode `node scripts/catalog-build.mjs --all-languages`.

Ao conectar por link, o portal guarda uma cópia local da lista em `data/lists/`. Se o link do provedor sair do ar, o catálogo continua abrindo pela cópia — os vídeos, claro, ainda precisam do provedor no ar para tocar.

## O que o portal faz

- **Player** com HLS (hls.js) e MP4, troca de áudio, retomada e próximo episódio.
- **Proxy próprio** (`/api/proxy`) para playlists HLS, segmentos e chaves AES — resolve CORS e a maioria dos bloqueios de referência.
- **Resolução sob demanda** (`/api/stream`) dos episódios do AnimeFire e do Hentai Lândia, com cache em memória.
- **Proxy com referer** para os CDs do Hentai Lândia, então o player toca os MP4 mesmo com proteção de referência.
- **Conversão sob demanda** (`/api/remux`, ffmpeg) para fontes `.mkv`, `.avi`, `.ts`, `.mov`.
- **Separação automática** por categoria e áudio, com limpeza de tags (`1080p`, `[DUB]`, `WEB-DL`, etc.).
- **Anime por serviço**: títulos de grupos Netflix, Disney+, Prime Video, MAX, Star+ e Viki reconhecidos como anime entram na seção Animes com filtro por serviço.
- **Agrupamento de episódios** em temporadas, por nome (`S01E02`, `1x02`, `EP 12`, `Anime - 12`).
- **Minha lista** e **Continuar assistindo** salvos no navegador (localStorage).
- **Canais ao vivo** com logo do provedor.
- **Busca** no catálogo local e no AnimeFire.

## Estrutura

```
iptv-premium/
  server.js               HTTP, rotas, estáticos
  lib/animefire.js        catálogo, detalhes e streams do AnimeFire
  lib/hentailandia.js     catálogo, detalhes e streams do Hentai Lândia
  lib/anime-db.js         base de animes e regra de anime por serviço
  lib/auth.js             contas, sessões, créditos, pedidos Pix e painel administrativo
  lib/pix.js              BR Code Pix estático (EMV + CRC16)
  lib/m3u.js              parser e normalização de listas M3U
  lib/xtream.js           cliente da API Xtream Codes
  lib/classify.js         categorias, áudio, ano, episódios e agrupamento
  lib/media.js            unificação de títulos (TMDB/IMDb, pôster, título normalizado)
  lib/catalog-db.js       catálogo SQLite (títulos, fontes, aliases, consultas)
  lib/sources.js          fontes, cache, catálogo e busca
  lib/proxy.js            proxy HLS/segmentos com reescrita de playlist
  lib/remux.js            ffmpeg para containers fora do padrão do navegador
  scripts/catalog-build.mjs    monta data/catalog.db a partir dos caches
  scripts/enrich-catalog.mjs   busca TMDB/IMDb por filme na API Xtream (retomável)
  data/anime-registry.json base de títulos de anime (gerada/cacheada)
  data/catalog.db         catálogo unificado (gerado pelo build)
  data/accounts.json      admins, painéis, clientes, pedidos e chave Pix (criado no primeiro uso)
  data/sources.json       suas fontes (criado no primeiro uso)
  data/lists/             cópia local das listas M3U conectadas
  data/cache/             catálogo lido de cada fonte
  public/                 portal (HTML/CSS/JS puro)
  public/entrar.html      login do cliente
  public/cadastro.html    cadastro de painel
  public/painel.html      painel administrativo
```

## Configuração

Variáveis de ambiente (opcionais):

| Variável | Padrão | Função |
|---|---|---|
| `PORT` | `8095` | porta do portal |
| `HOST` | `0.0.0.0` | interface (use `127.0.0.1` para só local) |
| `FFMPEG_PATH` | `ffmpeg` | caminho do executável, se não estiver no PATH |
| `UV_ADMIN_EMAIL` | `admin@ultravision.tv` | email do admin criado no primeiro boot |
| `UV_ADMIN_PASSWORD` | aleatória | senha do admin no primeiro boot |
| `UV_PROVIDER_ACCOUNTS` | `../lunyx-tv/data/accounts.json` | arquivo de contas do provedor Xtream/M3U |

Para acessar do celular na mesma rede: `http://IP-DO-PC:8095`.

## Limites

- O navegador não toca todo container/codec. MKV/AVI passam pelo ffmpeg (remux `-c copy`); se o áudio for AC-3/DTS, pode não sair som no Chrome.
- Legenda embutida em MKV (PGS) não é exibida no player web.
- A lista do provedor precisa estar acessível pela máquina onde o portal roda.
- Fonte fora do ar mostra o erro no cartão da fonte e mantém o último cache bom.
- O catálogo do AnimeFire depende do serviço deles estar no ar; o cache local cobre seis horas.

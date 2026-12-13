# Lunyx Play

Portal de streaming premium no navegador: **filmes, séries, doramas, animes e canais ao vivo** em um só catálogo, com player HLS, retomada, minha lista e app Android próprio.

Sem painel administrativo, sem cadastro e sem build de front-end. O servidor é Node puro.

## Repositório

| Pasta | O que é |
|---|---|
| `/` | portal **Lunyx Play** (Node, porta 8095) — o site |
| `provider/` | **Lunyx TV**: provedor Xtream Codes/M3U que serve o mesmo acervo (porta 8081) |
| `android/` | código do APK **Lunyx Play** (WebView, tela cheia e descoberta do servidor na rede) |

O APK pronto fica em `public/LunyxPlay.apk` e é servido em `/baixar.html`.

Ordem de subida:

```bash
npm start                                  # portal, porta 8095
cd provider && node sync.js && npm start   # provedor, porta 8081
```

O `provider/sync.js` lê o catálogo do portal (pasta acima) e gera `provider/data/catalog.json`.

## Publicar na internet

Um comando sobe as três partes atrás de um endereço HTTPS:

```powershell
.\deploy\start.ps1
```

O proxy de entrada (`deploy/proxy.mjs`, porta 8098) entrega o portal em `/` e o provedor em `/tv`, e o script abre um túnel Cloudflare (`https://....trycloudflare.com`). Também grava o endereço em `deploy/public-url.txt`.

- Só rede local: `.\deploy\start.ps1 -NoTunnel`
- Parar tudo: `.\deploy\stop.ps1`
- Conferir: `https://SEU-ENDERECO/__deploy/health`

Para endereço fixo (`https://lunyxplay.pp.ua`), o passo a passo do túnel nomeado está em [`deploy/README.md`](deploy/README.md).

## O que tem

- Catálogo com **~159 mil títulos** (filmes, séries, doramas, animes e canais), com pôster, sinopse, nota e ano.
- Linhas por serviço: **Netflix, Prime Video, Disney+, MAX, Globoplay, Apple TV+, Star+, Viki, AnimeFire**.
- Filtro por origem em cada seção (filmes, séries, doramas, animes) e página própria de cada serviço, com contagem por tipo.
- Player com HLS (hls.js local, sem CDN), troca de áudio dublado/legendado, retomada automática e próximo episódio.
- Proxy próprio (`/api/proxy`) para playlists, segmentos e chaves AES — resolve CORS e bloqueios de referência.
- Conversão sob demanda (`/api/remux`, ffmpeg) para `.mkv`, `.avi`, `.ts`, `.mov`.
- Separação automática por categoria e áudio, limpeza de tags (`1080p`, `[DUB]`, `WEB-DL`).
- Agrupamento de episódios em temporadas (`S01E02`, `1x02`, `EP 12`).
- Fontes M3U, Xtream Codes e AnimeFire, com cache local e fallback para a última cópia boa.
- **APK** do app em `/baixar.html` e `/LunyxPlay.apk`, com descoberta automática do servidor na rede.

## Rodar

```bash
npm start
```

Abra <http://localhost:8095>. Node 20+ e pronto, sem dependências.

### Docker

```bash
docker compose up -d --build
```

O portal fica em `http://localhost:8095`. Os volumes guardam `data/cache` e `data/lists`.

## Fontes

O catálogo vem de `data/sources.json`. Cada fonte tem um tipo:

| Tipo | Campos |
|---|---|
| `m3u` | `url` (link da lista) ou `file` (caminho em `data/lists/`) |
| `xtream` | `host`, `username`, `password` |
| `animefire` | embutido, sem configuração |

Exemplo em `data/sources.example.json`. O arquivo real é criado no primeiro uso e pode conter credenciais do seu provedor — mantenha o repositório privado.

Cache por fonte em `data/cache/`, com TTL de 2 h (Xtream) e 6 h (M3U/AnimeFire). `POST /api/refresh` relê tudo.

## API

| Rota | Função |
|---|---|
| `GET /api/home` | linhas da home, destaques e contadores |
| `GET /api/catalog?section=&q=&audio=&year=&sort=&limit=&offset=` | catálogo paginado |
| `GET /api/search?q=` | busca local + AnimeFire |
| `GET /api/item/:id` | detalhe e episódios |
| `GET /api/stream?ep=` | resolve a fonte do episódio |
| `GET /api/proxy?u=` | proxy HLS/segmentos |
| `GET /api/remux?u=` | remux via ffmpeg |
| `GET /api/sources` | fontes e status |
| `POST /api/sources` | adiciona fonte |
| `DELETE /api/sources/:id` | remove fonte |

## Configuração

| Variável | Padrão | Função |
|---|---|---|
| `PORT` | `8095` | porta do portal |
| `HOST` | `0.0.0.0` | interface |
| `FFMPEG_PATH` | `ffmpeg` | caminho do executável |

Para acessar do celular na mesma rede: `http://IP-DO-PC:8095`.

## Estrutura

```
server.js               HTTP, rotas, estáticos
lib/animefire.js        catálogo, detalhes e streams do AnimeFire
lib/m3u.js              parser e normalização de M3U
lib/xtream.js           cliente da API Xtream Codes
lib/classify.js         categorias, áudio, ano, episódios
lib/sources.js          fontes, cache, catálogo, busca e linhas da home
lib/proxy.js            proxy HLS/segmentos com reescrita de playlist
lib/remux.js            ffmpeg para containers fora do padrão do navegador
data/sources.json       fontes configuradas
data/cache/             catálogo lido de cada fonte
data/lists/             cópia local de listas M3U
public/                 portal (HTML/CSS/JS puro) e APK
```

## App Android

`public/LunyxPlay.apk` (pacote `app.lunyx.play`) é um WebView do portal, em tela cheia. A página `/baixar.html` mostra o endereço atual do servidor e o download.

Se o IP do PC mudar, o app oferece **Procurar servidor na rede** na tela de erro; ele varre a faixa local e encontra o portal.

## Deploy

O projeto é um servidor Node: precisa de um host que rode Node (PC, VPS, NAS, Docker, Render, Railway). Hospedagem estática (Lovable, GitHub Pages, Vercel static) não executa `server.js` e não serve o catálogo nem o proxy.

Nesta máquina: `.\deploy\start.ps1` sobe portal, provedor, proxy de entrada e túnel HTTPS (ver [`deploy/README.md`](deploy/README.md)).

Em VPS/NAS, use o `Dockerfile`/`docker-compose.yml` ou os dois `node server.js`, e coloque Caddy/Nginx/Cloudflare na frente. Os links de M3U, da API e do proxy usam o host da requisição (`X-Forwarded-Host`/`X-Forwarded-Proto`/`X-Forwarded-Prefix`), então funcionam atrás de proxy com prefixo.

## Limites

- O navegador não toca todo container/codec. MKV/AVI passam pelo ffmpeg (remux `-c copy`); áudio AC-3/DTS pode ficar sem som no Chrome.
- Legenda embutida em MKV (PGS) não aparece no player web.
- Cada fonte precisa estar acessível pela máquina onde o portal roda.
- Fonte fora do ar mantém o último cache bom; o vídeo ainda depende da origem.
- O catálogo do AnimeFire depende do serviço estar no ar (cache de 6 h).

# UltraVision

Portal de streaming premium para assistir no navegador: **animes de 2026 legendados e dublados, filmes de anime, canais ao vivo** e, se você conectar seu provedor, filmes dublados, doramas e séries. Sem painel de administração, sem cadastro, sem build de front-end.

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
  lib/m3u.js              parser e normalização de listas M3U
  lib/xtream.js           cliente da API Xtream Codes
  lib/classify.js         categorias, áudio, ano, episódios e agrupamento
  lib/sources.js          fontes, cache, catálogo e busca
  lib/proxy.js            proxy HLS/segmentos com reescrita de playlist
  lib/remux.js            ffmpeg para containers fora do padrão do navegador
  data/anime-registry.json base de títulos de anime (gerada/cacheada)
  data/sources.json       suas fontes (criado no primeiro uso)
  data/lists/             cópia local das listas M3U conectadas
  data/cache/             catálogo lido de cada fonte
  public/                 portal (HTML/CSS/JS puro)
```

## Configuração

Variáveis de ambiente (opcionais):

| Variável | Padrão | Função |
|---|---|---|
| `PORT` | `8095` | porta do portal |
| `HOST` | `0.0.0.0` | interface (use `127.0.0.1` para só local) |
| `FFMPEG_PATH` | `ffmpeg` | caminho do executável, se não estiver no PATH |

Para acessar do celular na mesma rede: `http://IP-DO-PC:8095`.

## Limites

- O navegador não toca todo container/codec. MKV/AVI passam pelo ffmpeg (remux `-c copy`); se o áudio for AC-3/DTS, pode não sair som no Chrome.
- Legenda embutida em MKV (PGS) não é exibida no player web.
- A lista do provedor precisa estar acessível pela máquina onde o portal roda.
- Fonte fora do ar mostra o erro no cartão da fonte e mantém o último cache bom.
- O catálogo do AnimeFire depende do serviço deles estar no ar; o cache local cobre seis horas.

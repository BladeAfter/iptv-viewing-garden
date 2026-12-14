# Lunyx TV

Provedor IPTV proprio: pega o acervo que ja esta espelhado no UltraVision, numera tudo e entrega para qualquer app como **Xtream Codes** ou **lista M3U**. O servidor tambem faz o proxy dos streams, entao o cliente nunca ve a URL do provedor de origem.

Sem dependencias. Node 20+ e pronto.

## O que ele entrega

| Recurso | Endereco |
|---|---|
| M3U para apps e TVs | `/get.php?username=USUARIO&password=SENHA&type=m3u_plus` |
| Xtream Codes | host `http://IP:8081`, usuario e senha |
| API Xtream | `/player_api.php` |
| EPG vazio | `/xmltv.php` |
| Status | `/health` |

O acervo atual: **1.485 canais**, **111.673 filmes**, **45.094 series** com **195.086 episodios** — inclui os **788 animes** do AnimeFire, com legendado e dublado resolvidos na hora.

## Como funciona

1. `sync.js` le o catalogo do UltraVision (`../iptv-premium`) e gera `data/catalog.json` com IDs numericos, categorias e episodios. Os animes do AnimeFire entram com os episodios cadastrados, sem gravar links que expiram.
2. `server.js` responde a API Xtream e a lista M3U, autenticando por usuario/senha.
3. Cada stream (`/live`, `/movie`, `/series`) e buscado da origem pelo servidor com `Range`, User-Agent de navegador e proxy de playlist HLS (`/hls`). O cliente recebe o video do seu host, nao do provedor.
4. Nos animes, o servidor resolve o link do episodio no AnimeFire no momento do play, escolhe legendado (ou dublado) e devolve o HLS pelo seu dominio.
5. Series das fontes Xtream que ainda nao tem episodios no catalogo entram com o ID da origem; quando o app pede `get_series_info`, o servidor busca as temporadas na origem e registra os IDs de episodio na hora.

## Rodar

```powershell
cd "D:\Documents\Projeto Padrão\lunyx-tv"
node sync.js
node manage.js add cliente1 senha123 30
npm start
```

Abra <http://localhost:8081/health> para conferir.

No Windows tambem da duplo clique em `iniciar.cmd` — ele gera o catalogo se ainda nao existir.

## Criar e gerenciar contas

```powershell
node manage.js list
node manage.js add cliente1 senha123 30 3     # usuario, senha, dias, conexoes simultaneas
node manage.js pass cliente1 novaSenha
node manage.js expire cliente1 90             # ou never
node manage.js max cliente1 2
node manage.js disable cliente1
node manage.js enable cliente1
node manage.js remove cliente1
```

Sem senha no `add`, o script gera uma aleatoria e mostra. As contas ficam em `data/accounts.json`; o servidor recarrega em ate 3 segundos, sem reiniciar.

Contas criadas pelo painel do UltraVision entram com `source: "ultravision"` e `maxConnections: 2`; o portal reescreve o arquivo preservando as contas locais. A flag `adult` controla o conteudo adulto: sem ela, as categorias marcadas como adultas (Adultos +18, Onlyfans, XXX - Adultos) somem da API Xtream e da M3U e os streams adultos respondem 403.

## Configurar no celular, TV ou PC

**Xtream Codes** (IPTV Smarters, TiviMate, GSE, SS IPTV etc.):

- Nome: qualquer
- Host/URL: `http://IP-DO-SERVIDOR:8081`
- Usuario e senha: os da conta
- Saida: `ts` ou `m3u8`

**M3U**:

```text
http://IP-DO-SERVIDOR:8081/get.php?username=cliente1&password=senha123&type=m3u_plus
```

## Usar o proprio provedor no UltraVision

Em **Fontes** do portal, conecte por link M3U:

```text
http://127.0.0.1:8081/get.php?username=cliente1&password=senha123&type=m3u_plus
```

Assim o portal tambem passa a tocar pelo servidor do provedor. Se quiser que todo o trafego saia por ele, remova a fonte original `iptv pro` depois de conferir que a nova esta funcionando.

## Expor para fora da rede

1. Libere a porta `8081` no firewall do Windows.
2. No roteador, redirecione `8081` para o IP da maquina.
3. Se tiver dominio, coloque um proxy reverso (Caddy, Nginx, Cloudflare Tunnel) na frente e defina em `data/settings.json`:

```json
{
  "name": "Lunyx TV",
  "port": 8081,
  "publicUrl": "https://tv.seudominio.com",
  "timezone": "America/Sao_Paulo",
  "maxConnectionsDefault": 3
}
```

Os links da M3U, da API e das playlists saem sempre com o endereco pelo qual o cliente acessou o servidor — LAN, IP publico ou dominio. Se houver proxy reverso, ele pode enviar `X-Forwarded-Host` e `X-Forwarded-Proto`. O `publicUrl` em `data/settings.json` e apenas um fallback para quando a requisicao nao traz `Host`.

O dominio so funciona quando o DNS aponta para esta maquina (ou para o tunel). Enquanto nao apontar, use o IP da LAN nos apps.

## Estrutura

```text
lunyx-tv/
  server.js           API Xtream, M3U, proxy de streams e contas
  sync.js             gera data/catalog.json a partir do UltraVision
  manage.js           cria, expira e remove contas
  lib/animefire.js    resolucao dos episodios e links do AnimeFire
  data/catalog.json   acervo numerado + origens Xtream para series sob demanda (gerado, ~90 MB)
  data/accounts.json  contas (criado no primeiro uso)
  data/settings.json  nome, porta, dominio publico, limite padrao
```

## Limites reais

- O acervo e um retrato do momento. Rodou `node sync.js` de novo? Reinicie o servidor para carregar os IDs novos.
- Os videos continuam vindo do provedor de origem e do AnimeFire. Se um deles cair, o catalogo abre, mas os streams daquela fonte nao tocam.
- Cada espectador consome uma conexao no provedor original. O limite por conta aqui (`maxConnections`) evita compartilhamento, mas nao aumenta a capacidade da origem.
- Sem transcodificacao: o cliente precisa tocar o codec original (H.264/AAC funciona em quase tudo; HEVC e AV1 dependem do aparelho). Nos animes, o servidor entrega o master HLS com as qualidades disponiveis e o app escolhe.
- O primeiro play de um anime leva alguns segundos a mais, porque o link e resolvido na hora e fica em cache por 30 minutos.
- Canais `.ts` sao entregues como estao; quem nao tocar TS deve usar um app que aceite `ts` (TiviMate, Smarters, VLC).
- Senhas ficam em texto puro em `data/accounts.json`, como em qualquer painel Xtream local. Nao exponha esse arquivo.

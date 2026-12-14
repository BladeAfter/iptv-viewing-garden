# Deploy

Sobe as tres partes numa maquina so, atras de um unico endereco HTTPS:

```
internet -> Cloudflare -> cloudflared -> proxy (8098) -> portal (8095)
                                                      -> provedor (8081) em /tv
```

O **proxy** (`proxy.mjs`) e o unico ponto de entrada: entrega o portal em `/` e o provedor em `/tv`. Ele repassa `X-Forwarded-Host`/`X-Forwarded-Proto`/`X-Forwarded-Prefix`, entao as listas M3U, os links da API Xtream e o proxy de video saem sempre no host publico que o cliente esta usando.

## Subir

```powershell
.\deploy\start.ps1
```

O script:

1. sobe o portal na 8095;
2. gera `provider/data/catalog.json` se ainda nao existir;
3. sobe o provedor na 8081;
4. sobe o proxy na 8098;
5. abre um tunel Cloudflare e imprime o endereco `https://....trycloudflare.com` (tambem gravado em `deploy/public-url.txt`).

So local (sem internet): `.\deploy\start.ps1 -NoTunnel`.

Parar tudo: `.\deploy\stop.ps1`.

Endpoints de conferencia:

| Endereco | O que e |
|---|---|
| `/__deploy/health` | estado do portal e do provedor |
| `/` | portal Lunyx Play |
| `/tv/health` | provedor |
| `/tv/get.php?username=...&password=...&type=m3u_plus` | lista M3U |
| `/tv/player_api.php?username=...&password=...` | API Xtream |

## Endereco fixo no seu dominio

O `trycloudflare.com` e temporario: muda a cada reinicio. Para usar `lunyxplay.pp.ua`:

1. Adicione o dominio no **Cloudflare** (plano Free) e troque os nameservers no painel do registrador. No `pp.ua` isso e feito na area do dominio (nic.ua), trocando os NS para os dois que o Cloudflare informar.
2. Autentique e crie o tunel nomeado:

   ```powershell
   .\deploy\bin\cloudflared.exe tunnel login
   .\deploy\bin\cloudflared.exe tunnel create lunyx-play
   .\deploy\bin\cloudflared.exe tunnel route dns lunyx-play lunyxplay.pp.ua
   ```

3. Copie `tunnel.example.yml` para `tunnel.yml`, preencha o ID do tunel e o caminho do `.json`.
4. Rode:

   ```powershell
   .\deploy\bin\cloudflared.exe tunnel --config .\deploy\tunnel.yml run
   ```

   Ou passe o token direto no script:

   ```powershell
   .\deploy\start.ps1 -TunnelToken "TOKEN_DO_TUNEL"
   ```

Depois disso, `https://lunyxplay.pp.ua` abre o portal e `https://lunyxplay.pp.ua/tv/...` serve o provedor, com HTTPS valido.

## Duck DNS (endereço já configurado)

O domínio `lunyxplayiptv.duckdns.org` já está criado no painel do Duck DNS (conta `coutoallan261@gmail.com`) e aponta para o IP público `170.81.219.3` (atualizado automaticamente via script/cron).

Para expor o portal na internet, faltam apenas dois passos nesta máquina:

### 1. Redirecionar portas no roteador

Abra as portas no roteador, apontando para o IP local da máquina (`192.168.1.10`):

| Porta externa | IP local | Porta interna | Serviço |
|---|---|---|---|
| `8095` | `192.168.1.10` | `8095` | Portal Lunyx Play |
| `8098` | `192.168.1.10` | `8098` | Proxy de entrada (provedor em `/tv`) |

### 2. Subir os servidores

```powershell
.\deploy\start.ps1 -NoTunnel
```

Depois disso:

- Portal: `http://lunyxplayiptv.duckdns.org:8095`
- Provedor/M3U/Xtream: `http://lunyxplayiptv.duckdns.org:8098/tv/...`
- Health: `http://lunyxplayiptv.duckdns.org:8098/__deploy/health`

O portal detecta o host da requisição via `X-Forwarded-Host`/`Host`, então as listas M3U, links Xtream e o player funcionam com o domínio Duck DNS automaticamente.

Aviso: sem Cloudflare o tráfego vai em **HTTP** (não criptografado) até o seu roteador. Se quiser HTTPS, use o tunel nomeado do Cloudflare descrito acima.

## Endereco fixo no seu dominio (Cloudflare)

O `trycloudflare.com` e temporario: muda a cada reinicio. Para usar `lunyxplay.pp.ua`:
   - `8095` → portal (http://lunyxplayiptv.duckdns.org:8095)
   - `8098` → proxy de entrada (http://lunyxplayiptv.duckdns.org:8098, provedor em /tv)

4. Rode localmente:

   ```powershell
   .\deploy\start.ps1 -NoTunnel
   ```

O portal detecta o host da requisição via `X-Forwarded-Host`/`Host`, então as listas M3U, links Xtream e player funcionam com o domínio Duck DNS automaticamente.

Aviso: sem Cloudflare o tráfego vai em HTTP (não criptografado) até o seu roteador.

## Servico no boot (opcional)

Para subir junto com o Windows, crie uma tarefa no Agendador apontando para:

```text
powershell.exe -ExecutionPolicy Bypass -File "D:\Documents\Projeto Padrão\iptv-premium\deploy\start.ps1"
```

Disparador: ao iniciar o sistema. Marque "Executar estando o usuario conectado ou nao" e "Executar com privilegios mais altos".

## Limites

- O PC precisa estar ligado; nao ha redundancia.
- A saida do tunel e criptografada, mas o Cloudflare termina o TLS: quem opera a conta Cloudflare ve o trafego HTTP. O video em si vai por HTTPS para o cliente.
- `trycloudflare` nao tem SLA e tem limite de banda; para uso continuo use o tunel nomeado.
- Links de midia de terceiros (provedor externo) continuam dependendo da origem estar no ar.

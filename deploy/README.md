# Deploy

Sobe as três partes numa máquina só, atrás de um único endereço HTTPS que funciona em **qualquer celular, dentro ou fora de casa** — sem abrir porta no roteador.

```
internet -> Cloudflare (HTTPS) -> cloudflared -> proxy (8098) -> portal (8095)
                                                              -> provedor (8081) em /tv
```

O **proxy** (`proxy.mjs`) é o ponto de entrada único: entrega o portal em `/` e o provedor em `/tv`. Ele repassa `X-Forwarded-Host`/`X-Forwarded-Proto`/`X-Forwarded-Prefix`, então as listas M3U, os links da API Xtream e o proxy de vídeo saem sempre no host público que o cliente está usando.

## Subir

```powershell
.\deploy\start.ps1 -Publicar
```

O script:

1. sobe o portal na 8095;
2. gera `provider/data/catalog.json` se ainda não existir;
3. sobe o provedor na 8081;
4. sobe o proxy na 8098;
5. abre o túnel Cloudflare e imprime o endereço `https://....trycloudflare.com`;
6. grava o endereço em `deploy/public-url.txt` e `deploy/public-url.json`;
7. com `-Publicar`, envia o `public-url.json` para o repositório — é esse arquivo que o app lê para se reconectar sozinho.

Só local (sem internet): `.\deploy\start.ps1 -NoTunnel`.

Parar tudo: `.\deploy\stop.ps1`.

Atualizar só o endereço público depois de reiniciar o túnel:

```powershell
.\deploy\publica.ps1
```

## Acesso de qualquer aparelho

| Endereço | O que é |
|---|---|
| `https://<tunel>.trycloudflare.com/` | portal Lunyx Play |
| `https://<tunel>.trycloudflare.com/tv/health` | provedor |
| `https://<tunel>.trycloudflare.com/__deploy/health` | estado do portal e do provedor |
| `https://<tunel>.trycloudflare.com/tv/get.php?username=...&password=...&type=m3u_plus` | lista M3U |
| `https://<tunel>.trycloudflare.com/tv/player_api.php?username=...&password=...` | API Xtream |

O endereço atual fica em `deploy/public-url.txt` e em `deploy/public-url.json`.

### Como o APK encontra o servidor

O app (`LunyxPlay.apk`) segue esta ordem:

1. **endereço salvo** — se responde, abre direto;
2. **endereço público publicado** — se o salvo estiver offline (ou for IP de rede local no 4G), o app busca o endereço atual em dois lugares públicos e usa o primeiro que responder:
   - gist `BladeAfter/ef24c7174c2574dd9ed99bbe931f5a84` (`deploy/public-url.json`);
   - tópico ntfy `lunyx-play-endpoint`.
3. **procura na rede local** — botão "Procurar servidor na rede" para achar o PC pelo Wi-Fi de casa;
4. **endereço manual** — segurar o dedo na tela abre o campo de endereço.

Na tela de erro existe o botão **"Usar endereço público"**, que força a busca do endereço atual.

Depois de reiniciar o túnel, rode `.\deploy\publica.ps1` uma vez: ele atualiza o gist, o ntfy, o repositório e os arquivos locais. Nenhum APK precisa ser reinstalado.

## Endereço fixo (opcional)

O `trycloudflare.com` muda quando o túnel reinicia (o app acompanha sozinho). Para ter um endereço que nunca muda, use um túnel nomeado do Cloudflare com domínio próprio:

1. Adicione o domínio no **Cloudflare** (plano Free) e troque os nameservers no registrador.
2. Autentique e crie o túnel:

   ```powershell
   .\deploy\bin\cloudflared.exe tunnel login
   .\deploy\bin\cloudflared.exe tunnel create lunyx-play
   .\deploy\bin\cloudflared.exe tunnel route dns lunyx-play lunyxplay.pp.ua
   ```

3. Copie `tunnel.example.yml` para `tunnel.yml`, preencha o ID do túnel e o caminho do `.json`.
4. Rode:

   ```powershell
   .\deploy\bin\cloudflared.exe tunnel --config .\deploy\tunnel.yml run
   ```

   Ou passe o token direto no script:

   ```powershell
   .\deploy\start.ps1 -TunnelToken "TOKEN_DO_TUNEL"
   ```

Depois disso, `https://lunyxplay.pp.ua` abre o portal e `https://lunyxplay.pp.ua/tv/...` serve o provedor, com HTTPS válido.

## Duck DNS (alternativa com porta aberta)

O domínio `lunyxplayiptv.duckdns.org` aponta para o IP público `170.81.219.3`. Ele só funciona se você **abrir as portas no roteador** — o que o túnel Cloudflare dispensa:

| Porta externa | IP local | Porta interna | Serviço |
|---|---|---|---|
| `8095` | `192.168.1.10` | `8095` | Portal Lunyx Play |
| `8098` | `192.168.1.10` | `8098` | Proxy de entrada (provedor em `/tv`) |

```powershell
.\deploy\start.ps1 -NoTunnel
```

- Portal: `http://lunyxplayiptv.duckdns.org:8095`
- Provedor/M3U/Xtream: `http://lunyxplayiptv.duckdns.org:8098/tv/...`

Sem Cloudflare o tráfego vai em **HTTP** (não criptografado).

## Serviço no boot (opcional)

Para subir junto com o Windows, crie uma tarefa no Agendador apontando para:

```text
powershell.exe -ExecutionPolicy Bypass -File "D:\Documents\Projeto Padrão\iptv-premium\deploy\start.ps1"
```

Disparador: ao iniciar o sistema. Marque "Executar estando o usuário conectado ou não".

## Limites

- O PC precisa estar ligado; sem redundância.
- O Cloudflare termina o TLS: quem opera a conta vê o tráfego HTTP. O vídeo em si vai por HTTPS até o cliente.
- Túnel rápido (`trycloudflare`) não tem SLA e tem limite de banda e de requisições simultâneas (por volta de 200 em voo). Se aparecer `429` do Cloudflare, espere alguns minutos ou use o túnel nomeado.
- Links de mídia de terceiros continuam dependendo da origem estar no ar.

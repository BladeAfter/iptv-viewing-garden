# UltraVision — app Android

App instalável que abre o **UltraVision** em tela cheia no celular. É um cliente WebView: toda a interface, catálogo e player continuam sendo os do portal, sem barra de navegador e sem distração.

- Pacote: `app.lunyx.play`
- Versão: 1.6 (code 7)
- Android mínimo: 7.0 (API 24)
- Alvo: Android 15 (API 35)
- APK assinado: `LunyxPlay.apk` (instala como **UltraVision**)

## Endereço

O app foi feito para funcionar **em qualquer celular, dentro ou fora de casa**, pelo endereço público HTTPS do portal:

```text
https://theories-den-carmen-broader.trycloudflare.com
```

Esse endereço muda quando o túnel do Cloudflare reinicia. Por isso o app **não depende dele fixo**: na abertura e na tela de erro ele lê o endereço atual nestas fontes públicas, na ordem:

```text
https://gist.githubusercontent.com/BladeAfter/ef24c7174c2574dd9ed99bbe931f5a84/raw/public-url.json
https://ntfy.sh/lunyx-play-endpoint/json?poll=1&since=all
```

e passa a usar o endereço que estiver lá. Basta rodar `.\deploy\publica.ps1` no PC para publicar o endereço novo — nenhum APK precisa ser reinstalado.

Ordem de conexão:

1. endereço salvo — se responde, abre direto;
2. endereço público publicado — usado se o salvo estiver offline ou se for IP de rede local no 4G/5G;
3. **Procurar servidor na rede** — varre a faixa local e acha o PC pelo Wi-Fi de casa;
4. endereço manual — **segurar o dedo na tela** abre o campo.

A tela de erro tem o botão **"Usar endereço público"**, que força a leitura do endereço atual.

## Instalar no celular

1. Copie `LunyxPlay.apk` para o celular (cabo USB, WhatsApp para si mesmo, Drive ou link direto).
2. Abra o arquivo no celular.
3. Se aparecer aviso, permita **instalar apps desconhecidos** para o app usado (Arquivos, Chrome).
4. Instale e abra **UltraVision**.

Funciona em Wi-Fi e em dados móveis, desde que o PC esteja ligado com o túnel de pé (`.\deploy\start.ps1 -Publicar`).

## Recompilar

Pré-requisitos:

- JDK 17 ou superior (`JAVA_HOME` ou `-Jdk`)
- Android SDK com `platforms\android-35` e `build-tools\35.0.1`
- Windows PowerShell

```powershell
cd "D:\Documents\Projeto Padrão\lunyx-play-android"
powershell -ExecutionPolicy Bypass -File .\build.ps1 -VersionName 1.4 -VersionCode 5
```

O script compila recursos com `aapt2`, Java com `javac`, dex com `d8`, alinha com `zipalign` e assina com `apksigner`. Saída: `LunyxPlay.apk`.

O keystore `lunyx.keystore` (alias `lunyx`, senha `lunyx-play-2026`) fica no projeto. Guarde-o: atualizações do APK precisam da mesma assinatura para instalar por cima.

## Estrutura

```text
lunyx-play-android/
  AndroidManifest.xml
  src/app/lunyx/play/MainActivity.java   WebView, tela cheia, endereço público e busca na rede
  res/                                   nome, tema e ícone
  build.ps1                              build completo sem Gradle
  lunyx.keystore                         chave de assinatura
  LunyxPlay.apk                          APK pronto
```

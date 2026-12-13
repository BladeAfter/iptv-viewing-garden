# Lunyx Play — app Android

App instalável que abre o **Lunyx Play** em tela cheia no celular. É um cliente WebView: toda a interface, catálogo e player continuam sendo os do portal, sem barra de navegador e sem distração.

- Pacote: `app.lunyx.play`
- Versão: 1.1 (code 2)
- Android mínimo: 7.0 (API 24)
- Alvo: Android 15 (API 35)
- APK assinado: `LunyxPlay.apk`

## Endereço

O app abre por padrão:

```text
http://192.168.1.10:8095
```

Se o IP do PC mudar, abra o app: a tela de erro mostra o campo de endereço e o botão **Procurar servidor na rede**, que varre a faixa local e acha o portal sozinho. Também dá para trocar o endereço **segurando o dedo na tela** por um instante.

Se o servidor estiver em outra máquina ou exposto por domínio, use o endereço correspondente, por exemplo `https://lunyxplay.pp.ua` quando o portal estiver publicado nesse domínio.

## Instalar no celular

1. Copie `LunyxPlay.apk` para o celular (cabo USB, WhatsApp para si mesmo, Drive ou link direto).
2. Abra o arquivo no celular.
3. Se aparecer aviso, permita **instalar apps desconhecidos** para o app usado (Arquivos, Chrome).
4. Instale e abra **Lunyx Play**.

O celular precisa estar na mesma rede Wi-Fi do PC enquanto o endereço for o IP local. O servidor do portal (`node server.js` em `iptv-premium`, porta 8095) precisa estar rodando.

## Recompilar

Pré-requisitos:

- JDK 17 ou superior (`JAVA_HOME` ou `-Jdk`)
- Android SDK com `platforms\android-35` e `build-tools\35.0.1`
- Windows PowerShell

```powershell
cd "D:\Documents\Projeto Padrão\lunyx-play-android"
powershell -ExecutionPolicy Bypass -File .\build.ps1
```

O script compila recursos com `aapt2`, Java com `javac`, dex com `d8`, alinha com `zipalign` e assina com `apksigner`. Saída: `LunyxPlay.apk`.

O keystore `lunyx.keystore` (alias `lunyx`, senha `lunyx-play-2026`) fica no projeto. Guarde-o: atualizações do APK precisam da mesma assinatura para instalar por cima.

## Estrutura

```text
lunyx-play-android/
  AndroidManifest.xml
  src/app/lunyx/play/MainActivity.java   WebView, tela cheia, troca de endereço
  res/                                   nome, tema e ícone
  build.ps1                              build completo sem Gradle
  lunyx.keystore                         chave de assinatura
  LunyxPlay.apk                          APK pronto
```

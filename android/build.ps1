param(
    [string]$Sdk = "$env:LOCALAPPDATA\Android\Sdk",
    [string]$Jdk = "",
    [string]$VersionName = "1.0",
    [int]$VersionCode = 1,
    [string]$StorePass = "lunyx-play-2026"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Push-Location $root
try {
    if (-not $Jdk) {
        if ($env:JAVA_HOME -and (Test-Path (Join-Path $env:JAVA_HOME "bin\javac.exe"))) {
            $Jdk = $env:JAVA_HOME
        } else {
            $candidates = Get-ChildItem "C:\Users\Allan\AppData\Local\Temp\opencode\android\jdk" -Directory -ErrorAction SilentlyContinue
            if ($candidates) { $Jdk = $candidates[0].FullName }
        }
    }
    if (-not $Jdk -or -not (Test-Path (Join-Path $Jdk "bin\javac.exe"))) {
        throw "JDK 17+ nao encontrado. Defina -Jdk ou JAVA_HOME."
    }

    $bt = Join-Path $Sdk "build-tools\35.0.1"
    $androidJar = Join-Path $Sdk "platforms\android-35\android.jar"
    $aapt2 = Join-Path $bt "aapt2.exe"
    $d8 = Join-Path $bt "d8.bat"
    $zipalign = Join-Path $bt "zipalign.exe"
    $apksigner = Join-Path $bt "apksigner.bat"
    $javac = Join-Path $Jdk "bin\javac.exe"
    $jar = Join-Path $Jdk "bin\jar.exe"
    $keytool = Join-Path $Jdk "bin\keytool.exe"

    foreach ($tool in @($aapt2, $d8, $zipalign, $apksigner, $androidJar, $javac, $jar, $keytool)) {
        if (-not (Test-Path $tool)) { throw "Ferramenta ausente: $tool" }
    }

    if (Test-Path "build") { Remove-Item "build" -Recurse -Force }
    New-Item -ItemType Directory -Path "build", "build\gen", "build\classes", "build\dex" -Force | Out-Null

    Write-Host "1/8 compilando recursos"
    & $aapt2 compile --dir res -o build\res.zip
    if ($LASTEXITCODE -ne 0) { throw "aapt2 compile falhou" }

    Write-Host "2/8 vinculando manifesto"
    & $aapt2 link -o build\base.apk `
        -I $androidJar `
        --manifest AndroidManifest.xml `
        --java build\gen `
        --min-sdk-version 24 `
        --target-sdk-version 35 `
        --version-code $VersionCode `
        --version-name $VersionName `
        build\res.zip
    if ($LASTEXITCODE -ne 0) { throw "aapt2 link falhou" }

    Write-Host "3/8 compilando java"
    $sources = @(Get-ChildItem "src" -Recurse -Filter *.java | ForEach-Object { $_.FullName })
    $sources += @(Get-ChildItem "build\gen" -Recurse -Filter *.java | ForEach-Object { $_.FullName })
    & $javac -encoding UTF-8 -source 1.8 -target 1.8 -classpath $androidJar -d build\classes $sources
    if ($LASTEXITCODE -ne 0) { throw "javac falhou" }

    Write-Host "4/8 gerando dex"
    $env:PATH = (Join-Path $Jdk "bin") + ";" + $env:PATH
    $classes = @(Get-ChildItem "build\classes" -Recurse -Filter *.class | ForEach-Object { $_.FullName })
    & $d8 --lib $androidJar --min-api 24 --output build\dex $classes
    if ($LASTEXITCODE -ne 0) { throw "d8 falhou" }

    Write-Host "5/8 adicionando classes.dex"
    & $jar uf build\base.apk -C build\dex classes.dex
    if ($LASTEXITCODE -ne 0) { throw "jar falhou" }

    Write-Host "6/8 alinhando"
    & $zipalign -f 4 build\base.apk build\aligned.apk
    if ($LASTEXITCODE -ne 0) { throw "zipalign falhou" }

    $keystore = "lunyx.keystore"
    if (-not (Test-Path $keystore)) {
        Write-Host "7/8 criando chave de assinatura"
        & $keytool -genkeypair -v -keystore $keystore -alias lunyx -keyalg RSA -keysize 2048 `
            -validity 10000 -storetype PKCS12 -storepass $StorePass -keypass $StorePass `
            -dname "CN=Lunyx Play, OU=Lunyx, O=Lunyx, C=BR"
        if ($LASTEXITCODE -ne 0) { throw "keytool falhou" }
    } else {
        Write-Host "7/8 chave existente"
    }

    Write-Host "8/8 assinando"
    & $apksigner sign --ks $keystore --ks-key-alias lunyx `
        --ks-pass ("pass:" + $StorePass) --key-pass ("pass:" + $StorePass) `
        --out LunyxPlay.apk build\aligned.apk
    if ($LASTEXITCODE -ne 0) { throw "apksigner falhou" }

    & $apksigner verify --print-certs LunyxPlay.apk
    Write-Host ""
    Write-Host "APK pronto: $root\LunyxPlay.apk"
    Write-Host "Tamanho: $([math]::Round((Get-Item 'LunyxPlay.apk').Length / 1KB, 1)) KB"
} finally {
    Pop-Location
}

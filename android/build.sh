#!/bin/bash
set -e
export PATH=/tmp/android-14:$PATH
export JAVA_HOME=/tmp/jdk-17.0.21.1+2
export PATH=$JAVA_HOME/bin:$PATH
AJ=/tmp/android-34/android.jar
KS=/workspace/apk-keys/jard.keystore
PW=$(cat /home/sandbox/.vault/apk-signing-key-jard-jard-keystore-54191f/password)
rm -rf build && mkdir -p build/gen build/classes build/dex
aapt2 compile --dir res -o build/res.zip
aapt2 link -o build/app-unsigned.apk -I "$AJ" --manifest AndroidManifest.xml -R build/res.zip --auto-add-overlay --java build/gen
javac -nowarn -encoding UTF-8 -source 8 -target 8 -bootclasspath "$AJ" -d build/classes $(find src build/gen -name '*.java')
find build/classes -name '*.class' > build/classes.txt
d8 --lib "$AJ" --min-api 21 --output build/dex $(cat build/classes.txt)
cd build/dex && zip -q ../app-unsigned.apk classes.dex && cd ..
zipalign -f 4 app-unsigned.apk app-aligned.apk
apksigner sign --ks "$KS" --ks-key-alias jard --ks-pass "pass:$PW" --key-pass "pass:$PW" --v1-signing-enabled true --v2-signing-enabled true --out jard-1.1.1.apk app-aligned.apk
apksigner verify --print-certs jard-1.1.1.apk
ls -la jard-1.1.1.apk

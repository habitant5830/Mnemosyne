
#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

VERSION=$(python3 -c 'import json; print(json.load(open("manifest.json"))["version"])')

if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    echo "ERROR: Invalid version in manifest.json: $VERSION"
    exit 1
fi

OUTPUT="dist/${VERSION}/Mnemosyne-${VERSION}.xpi"

if [[ -f "$OUTPUT" ]]; then
    echo "ERROR: This version has already been built:"
    echo "$OUTPUT"
    echo "Increase the version in manifest.json before building again."
    exit 1
fi

mkdir -p "dist/${VERSION}"

7z a -tzip "$OUTPUT" \
    ./manifest.json \
    ./background.js \
    ./content.js \
    ./storage.js \
    ./popup \
    ./subscriptions.html \
    ./subscriptions.js \
    ./subscriptions.css \
    ./icons \
    ./LICENSE


7z t "$OUTPUT"

echo
echo "Build complete: $OUTPUT"

#!/bin/zsh
# D2 on Stellar mainnet: one paid call through the released paywall kit.
# The founder runs this in his own terminal; the buyer key never leaves his shell:
#   BUYER_SECRET=$(stellar keys secret aid-pubnet-operator) /private/tmp/claude-501/s/675697992263/scratchpad/d2/run-d2-mainnet.sh
# It installs the kit from the public npm registry, starts the example seller (which holds
# no key), pays GET /weather once (0.01 USDC at most), prints the receipt and stops the seller.
set -u
D=/private/tmp/claude-501/s/675697992263/scratchpad/d2/seller-live
PAY_TO=GARC7OFBBQCZJ5N3LCI7HTTYJ2MMPDAFDNGIHSQMZ7EPJ5EAWQJ5R6I5
KIT=@a-identity/stellar-paywall@0.1.0
cd "$D" || { echo "The seller folder is missing. Nothing was paid."; exit 1; }
[ -n "${BUYER_SECRET:-}" ] || { echo "BUYER_SECRET is not set. Nothing was paid."; exit 1; }

echo "1/3 installing $KIT from the public npm registry"
ok=0
for try in 1 2 3 4 5 6; do
  if npm install --no-audit --no-fund --registry https://registry.npmjs.org "$KIT" 'express@^5.3.0' '@x402/core@~2.35.0' '@x402/fetch@~2.35.0' '@x402/stellar@~2.35.0' > install.log 2>&1; then ok=1; break; fi
  echo "  the registry does not serve it yet, trying again in 10 seconds ($try of 6)"
  sleep 10
done
[ "$ok" = 1 ] || { echo "npm install failed, see $D/install.log. Nothing was paid."; exit 1; }
node -e 'const p=JSON.parse(require("fs").readFileSync("node_modules/@a-identity/stellar-paywall/package.json","utf8"));const l=JSON.parse(require("fs").readFileSync("package-lock.json","utf8"));const e=l.packages["node_modules/@a-identity/stellar-paywall"];console.log("  kit installed:",p.name+"@"+p.version);console.log("  resolved from:",e.resolved);console.log("  integrity:",e.integrity)' | tee kit-installed.txt

echo "2/3 starting the example seller on port 4021 (it holds no key)"
env -u BUYER_SECRET STELLAR_NETWORK=stellar:pubnet PAY_TO=$PAY_TO FACILITATOR=a-identity STELLAR_RPC_URL=https://mainnet.sorobanrpc.com PRICE_USD=0.01 PORT=4021 node server.mjs > seller.log 2>&1 &
SELLER=$!
trap 'kill $SELLER 2>/dev/null' EXIT
up=0
for try in 1 2 3 4 5 6 7 8 9 10; do
  if curl -s -m 3 localhost:4021/ > seller-root.json 2>/dev/null && [ -s seller-root.json ]; then up=1; break; fi
  sleep 1
done
[ "$up" = 1 ] || { echo "The seller did not start, see $D/seller.log. Nothing was paid."; exit 1; }
echo "  seller says: $(cat seller-root.json)"

echo "3/3 paying GET /weather once, 0.01 USDC at most, to $PAY_TO"
STELLAR_NETWORK=stellar:pubnet STELLAR_RPC_URL=https://mainnet.sorobanrpc.com EXPECT_PAY_TO=$PAY_TO MAX_PRICE_USD=0.01 node pay.mjs http://localhost:4021/weather --i-understand-real-money 2>&1 | tee buyer.log
echo "exit of the buyer: ${pipestatus[1]}" | tee -a buyer.log
echo "DONE $(date -u +%Y-%m-%dT%H:%M:%SZ). Logs: $D/buyer.log and $D/seller.log"

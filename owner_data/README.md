# Owner data - never ship this folder to a buyer

`country_packs.json` holds the private 20 country packs and 400 zone coordinates.

It is here so the owner can upload it to D1 through the admin console. A buyer
build must never contain it: the client ships a `remote_only` stub, and the
Worker returns only the packs a session is allowed to see, with canary shifted
coordinates in the 5th decimal place.

## Upload

Owner console, `admin.html`, drag and drop, or:

```bash
curl -s X POST https://YOUR-DOMAIN/api/admin/packs \
  -H "content-type: application/json" \
  -H "x-admin-secret: $RG_ADMIN_SECRET" \
  --data-binary @<(python -c "import json;print(json.dumps({'packs':json.load(open('country_packs.json'))['packs']}))")
```

Or use the migration helper for both accounts and packs:

```bash
export RG_ADMIN_SECRET=...
python ../client_v7_1/migrate_gs_to_d1.py \
  --backend https://YOUR-DOMAIN \
  --accounts accounts.csv \
  --packs country_packs.json
```

## Canary rule

The Worker shifts each zone pin by 1 to 9 units in the 5th decimal place, seeded
from the device hash, pack slug and zone name. The shift is deterministic per
device, so a leaked pack can be matched back to the account that received it
while the zone stays accurate to about one metre.

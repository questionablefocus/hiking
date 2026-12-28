# Places seed data

Real places within 5 km of the South Downs Way and the West Highland Way (1,770 rows, every category), as `places-gb.places` rows exactly as D1 stores them (`attributes` is JSON text). Exported read-only from the production `hiking-places-gb` database by:

```sh
node scripts/export-places-fixture.ts [route slug ...]   # defaults to south-downs-way west-highland-way
```

The export uses the same route chunks and distance-to-line code as `GET /api/routes/:slug/places` (`app/lib/route-proximity.ts`). Only two routes are included because the South West Coast Path alone has about 16,000 places within 5 km.

`pnpm db:seed:local` and the Worker tests load this file. PR previews don't need it: the preview places database holds every UK place from the places import.

Data © OpenStreetMap contributors (ODbL).

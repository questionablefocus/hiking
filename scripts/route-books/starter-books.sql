-- Starter route books (PLAN A6), seeded once into production as unpublished drafts for the user to edit and
-- publish in the admin. Only routes that exist in production `core` as main routes on 2026-12-30 are listed.
-- Not found then: the Pennine Bridleway (only a 13 km "interim route for walkers" is mapped as a route). The Tour
-- du Mont Blanc is left out of the Caminos book: it isn't a pilgrim route.
--
-- Apply once, after reviewing it:
--   pnpm exec wrangler d1 execute CORE_DB --remote --file scripts/route-books/starter-books.sql
-- Applying it again changes nothing: books that already exist (by slug) are left alone, and routes are only added
-- to a book that has none yet.

INSERT INTO route_books (slug, title, area, intro, status, position, created_at, updated_at)
VALUES
  (
    'englands-national-trails',
    'England''s National Trails',
    'England',
    'England''s National Trails are its finest long-distance walks: well waymarked with an acorn symbol, looked after by National Trails, and with places to stay all along them.

This book has fifteen of them, from Hadrian''s Wall Path in the north to the South West Coast Path. Some make a long weekend, others take weeks, and the King Charles III England Coast Path, still being completed, runs all the way round the coast.',
    'draft',
    0,
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  ),
  (
    'caminos-to-santiago',
    'The Caminos to Santiago',
    'Spain and Portugal',
    'The Caminos are the pilgrim routes to the cathedral of Santiago de Compostela in Galicia, where tradition holds that St James is buried. Pilgrims have walked them for over a thousand years, staying in albergues, the pilgrims'' hostels along the way. Walk at least the last 100 km to earn the Compostela, the pilgrim''s certificate.

The Francés is the classic. The Norte follows Spain''s north coast, the Primitivo is the oldest and hilliest, and the Portugués and Inglés are shorter. From Santiago, the way to Fisterra and Muxía carries on to the Atlantic.',
    'draft',
    1,
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  ),
  (
    'londons-capital-ring-and-loop',
    'London''s Capital Ring and LOOP',
    'London',
    'Two waymarked rings of walks around London. Each is split into sections that start and end near a station, so you can walk them a day at a time from home.

The Capital Ring circles inner London for about 125 km, through parks, woods and commons and along canals and rivers. The London LOOP (the London Outer Orbital Path) goes round the edge of Greater London for about 240 km, through the farmland, woods and nature reserves on the city''s fringe.',
    'draft',
    2,
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  )
ON CONFLICT (slug) DO NOTHING;

WITH book_routes (slug, route_id, position, note) AS (
  VALUES
    ('englands-national-trails', 'osm:relation:38791', 0, 'Coast to coast along the line of the Roman wall.'),
    ('englands-national-trails', 'osm:relation:4080347', 1, 'Britain''s first National Trail, opened in 1965.'),
    ('englands-national-trails', 'osm:relation:12145', 2, NULL),
    ('englands-national-trails', 'osm:relation:4087652', 3, NULL),
    ('englands-national-trails', 'osm:relation:16327216', 4, NULL),
    ('englands-national-trails', 'osm:relation:9649', 5, 'Along the border between England and Wales.'),
    ('englands-national-trails', 'osm:relation:77958', 6, 'With the Norfolk Coast Path, one National Trail.'),
    ('englands-national-trails', 'osm:relation:77959', 7, NULL),
    ('englands-national-trails', 'osm:relation:65239', 8, NULL),
    ('englands-national-trails', 'osm:relation:20469', 9, 'From the river''s source in the Cotswolds into London.'),
    ('englands-national-trails', 'osm:relation:8879', 10, NULL),
    ('englands-national-trails', 'osm:relation:1957071', 11, NULL),
    ('englands-national-trails', 'osm:relation:77976', 12, NULL),
    ('englands-national-trails', 'osm:relation:2376086', 13, NULL),
    ('englands-national-trails', 'osm:relation:3971851', 14, 'Still being completed.'),
    ('caminos-to-santiago', 'osm:relation:2163573', 0, NULL),
    ('caminos-to-santiago', 'osm:relation:19001007', 1, NULL),
    ('caminos-to-santiago', 'osm:relation:19298101', 2, NULL),
    ('caminos-to-santiago', 'osm:relation:12786090', 3, 'From Porto.'),
    ('caminos-to-santiago', 'osm:relation:1102966', 4, NULL),
    ('caminos-to-santiago', 'osm:relation:385098', 5, 'On from Santiago to the coast.'),
    ('londons-capital-ring-and-loop', 'osm:relation:10952', 0, NULL),
    ('londons-capital-ring-and-loop', 'osm:relation:4601', 1, NULL)
),
books_without_routes AS MATERIALIZED (
  SELECT id, slug FROM route_books
  WHERE NOT EXISTS (SELECT 1 FROM route_book_routes WHERE route_book_routes.book_id = route_books.id)
)
INSERT INTO route_book_routes (book_id, route_id, position, note)
SELECT books_without_routes.id, book_routes.route_id, book_routes.position, book_routes.note
FROM book_routes JOIN books_without_routes ON books_without_routes.slug = book_routes.slug;

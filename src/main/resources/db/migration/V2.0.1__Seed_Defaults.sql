-- V2.0.1__Seed_Defaults.sql
-- Idempotent starter data for settings, categories, and drinks.

INSERT INTO bar_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

INSERT INTO drink_category (name, color, sort_order) VALUES
    ('Bier', '#FF9500', 10),
    ('Softdrinks', '#007AFF', 20),
    ('Longdrinks', '#AF52DE', 30),
    ('Shots', '#FF3B30', 40)
ON CONFLICT (name) DO NOTHING;

INSERT INTO drink (category_id, name, price_cents, icon, active, sort_order)
SELECT c.id, v.name, v.price_cents, v.icon, true, v.sort_order
FROM (
    VALUES
        ('Bier', 'Helles', 200, 'sports_bar', 10),
        ('Bier', 'Weizen', 250, 'sports_bar', 20),
        ('Bier', 'Radler', 200, 'sports_bar', 30),
        ('Softdrinks', 'Cola', 150, 'local_drink', 40),
        ('Softdrinks', 'Spezi', 150, 'local_drink', 50),
        ('Softdrinks', 'Wasser', 100, 'water_drop', 60),
        ('Longdrinks', 'Gin Tonic', 450, 'local_bar', 70),
        ('Longdrinks', 'Aperol Spritz', 450, 'wine_bar', 80),
        ('Shots', 'Shot', 200, 'liquor', 90)
) AS v(category_name, name, price_cents, icon, sort_order)
JOIN drink_category c ON c.name = v.category_name
WHERE NOT EXISTS (
    SELECT 1 FROM drink d WHERE d.name = v.name
);

CREATE TABLE IF NOT EXISTS clinic_inventory_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  owner_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  name TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  quantity REAL NOT NULL CHECK(quantity >= 0),
  unit TEXT NOT NULL,
  minimum REAL NOT NULL CHECK(minimum >= 0),
  location TEXT NOT NULL,
  expiration TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS clinic_inventory_item_request_idx ON clinic_inventory_items(owner_id, request_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS clinic_inventory_owner_idx ON clinic_inventory_items(owner_id, id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS clinic_inventory_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  owner_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  item_id INTEGER NOT NULL REFERENCES clinic_inventory_items(id),
  type TEXT NOT NULL CHECK(type IN ('Entrada','Consumo')),
  quantity REAL NOT NULL CHECK(quantity > 0),
  location TEXT NOT NULL,
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS clinic_inventory_movement_request_idx ON clinic_inventory_movements(owner_id, request_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS clinic_inventory_movements_owner_idx ON clinic_inventory_movements(owner_id, id);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS clinic_inventory_apply_movement
AFTER INSERT ON clinic_inventory_movements
BEGIN
  UPDATE clinic_inventory_items SET quantity = quantity + CASE WHEN NEW.type = 'Entrada' THEN NEW.quantity ELSE -NEW.quantity END
  WHERE id = NEW.item_id AND owner_id = NEW.owner_id;
END;

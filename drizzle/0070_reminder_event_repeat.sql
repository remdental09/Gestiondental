-- Recordatorios personales que se repiten (cumpleaños cada año, arriendo cada mes, reunión cada semana).
-- event_repeat: '' no se repite, 'semana', 'mes' o 'año'. event_anchor: día del mes original (1-31), para que
-- un evento del 31 que pasa por febrero (28) vuelva al 31 en marzo, y un 29 de febrero vuelva en año bisiesto.
ALTER TABLE reminders ADD COLUMN event_repeat TEXT NOT NULL DEFAULT '';
ALTER TABLE reminders ADD COLUMN event_anchor INTEGER NOT NULL DEFAULT 0;

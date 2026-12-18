CREATE TABLE IF NOT EXISTS visit_usage_daily (
 day TEXT NOT NULL, source TEXT NOT NULL, task TEXT NOT NULL, result TEXT NOT NULL,
 seconds INTEGER NOT NULL, previous TEXT NOT NULL, total INTEGER NOT NULL DEFAULT 1,
 PRIMARY KEY(day,source,task,result,seconds,previous)
);

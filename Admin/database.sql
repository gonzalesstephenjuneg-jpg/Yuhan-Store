CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY,
    branch TEXT DEFAULT 'Main Branch',
    payment_method TEXT,
    name TEXT,
    date TEXT,
    address TEXT,
    phone TEXT,
    unit TEXT,
    model TEXT,
    cod REAL,
    gross_amount REAL,
    term TEXT,
    due_date TEXT
);
CREATE TABLE IF NOT EXISTS ledger_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id TEXT,
    payment_date TEXT,
    or_number TEXT,
    amount TEXT,
    credit TEXT,
    balance REAL
);

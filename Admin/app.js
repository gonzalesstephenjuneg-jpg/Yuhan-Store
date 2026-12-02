let db = null;
        let SQL = null;
        let customers = [];
        let formLedgerState = [];
        let cloudSession = null;
        let realtimeRefreshTimeout = null;
        let deferredAdminInstallPrompt = null;
        let selectedCloudImportFile = null;
        let pendingCloudImport = null;

        function setAdminAuthButtons(isAuthenticated) {
            document.getElementById('admin-login-button').classList.toggle('hidden', isAuthenticated);
            document.getElementById('admin-login-button').classList.toggle('flex', !isAuthenticated);
            document.getElementById('admin-logout-button').classList.toggle('hidden', !isAuthenticated);
            document.getElementById('admin-logout-button').classList.toggle('flex', isAuthenticated);
        }

        async function loginAdmin() {
            try {
                await window.SNYCloud.signOut();
            } catch (error) {
                console.error('Could not reset the Supabase session before login:', error);
                showToast(error.message || 'Could not start login. Please try again.', 'error');
                return;
            }
            sessionStorage.setItem('sny_admin_login_requested', 'true');
            window.location.reload();
        }

        async function logoutAdmin() {
            const button = document.getElementById('admin-logout-button');
            button.disabled = true;
            try {
                await window.SNYCloud.signOut();
                sessionStorage.removeItem('sny_admin_login_requested');
                window.location.reload();
            } catch (error) {
                console.error('Could not sign out of Supabase:', error);
                showToast(error.message || 'Could not log out. Please try again.', 'error');
                button.disabled = false;
            }
        }

        function getBranchDisplayName(name) {
            return /\bbranch$/i.test(name) ? name : `${name} Branch`;
        }

        function populateBranchSelect(selectId, fixedOptions, branchLabel) {
            const select = document.getElementById(selectId);
            const previousValue = select.value;
            const options = [
                ...fixedOptions,
                ...cloudSession.branches.map(branch => ({
                    value: branch.name,
                    label: branchLabel(branch.name)
                }))
            ];

            while (select.firstChild) select.removeChild(select.firstChild);
            options.forEach(({ value, label }) => {
                const option = document.createElement('option');
                option.value = value;
                option.textContent = label;
                select.appendChild(option);
            });

            select.value = options.some(option => option.value === previousValue)
                ? previousValue
                : (options[0] ? options[0].value : '');
        }

        function populateBranchControls() {
            const allBranchesOption = { value: 'ALL', label: 'All Branches' };
            populateBranchSelect('cust-branch', [], getBranchDisplayName);
            populateBranchSelect('cloud-import-branch', [
                { value: '', label: 'Select a target branch' }
            ], getBranchDisplayName);
            populateBranchSelect('default-import-branch-tag', [
                { value: 'AUTO', label: 'Auto-Detect from Filename / Customer Address' }
            ], name => `Force Tag as ${getBranchDisplayName(name)}`);
            populateBranchSelect('branch-filter-select', [
                { value: 'ALL', label: 'All Branches Consolidated' }
            ], name => `${getBranchDisplayName(name)} Only`);
            populateBranchSelect('address-branch-filter', [allBranchesOption], getBranchDisplayName);
            populateBranchSelect('audit-branch-filter', [allBranchesOption], getBranchDisplayName);
        }

        function updateBranchBadges(branchCounts) {
            const container = document.getElementById('branch-badge-distribution');
            const badgeStyles = [
                'bg-emerald-500/10 text-emerald-300 border-emerald-500/20',
                'bg-cyan-500/10 text-cyan-300 border-cyan-500/20',
                'bg-amber-500/10 text-amber-300 border-amber-500/20',
                'bg-indigo-500/10 text-indigo-300 border-indigo-500/20'
            ];
            container.replaceChildren();

            cloudSession.branches.forEach((branch, index) => {
                const badge = document.createElement('span');
                badge.className = `text-[10px] px-2 py-0.5 rounded border ${badgeStyles[index % badgeStyles.length]}`;
                badge.appendChild(document.createTextNode(`${branch.name}: `));

                const count = document.createElement('strong');
                count.textContent = String(branchCounts.get(branch.name) || 0);
                badge.appendChild(count);
                container.appendChild(badge);
            });
        }

        async function refreshBranchesFromCloud() {
            try {
                cloudSession.branches = await window.SNYCloud.getBranches();
                populateBranchControls();
                await loadCustomersFromSQLite();
            } catch (error) {
                console.error('Could not refresh the branch list:', error);
                showToast(error.message || 'Could not refresh the branch list.', 'error');
            }
        }

        
        const sampleBranchSeedData = [
            {
                id: 'dml-001',
                branch: 'Dumalag',
                paymentMethod: '6months',
                name: 'Maria Clara Santos',
                date: '2026-02-10',
                address: 'Poblacion, Dumalag, Capiz',
                phone: '09181234567',
                unit: 'Laptop',
                model: 'Lenovo IdeaPad Slim 3',
                cod: 5000,
                grossAmount: 32000,
                term: '6 Months Installment Plan',
                dueDate: '2026-08-10',
                ledger: [
                    { paymentDate: '2026-02-10', orNumber: '', amount: '5000', credit: '5000', balance: 27000 },
                    { paymentDate: '2026-03-10', orNumber: '', amount: '4500', credit: '4500', balance: 22500 }
                ]
            },
            {
                id: 'tpz-001',
                branch: 'Tapaz',
                paymentMethod: '6months',
                name: 'Juan Dela Cruz',
                date: '2026-01-15',
                address: 'San Nicolas, Tapaz, Capiz',
                phone: '09209876543',
                unit: 'Smartphone',
                model: 'Samsung Galaxy A55 5G',
                cod: 3000,
                grossAmount: 24000,
                term: '6 Months Installment Plan',
                dueDate: '2026-07-15',
                ledger: [
                    { paymentDate: '2026-01-15', orNumber: '', amount: '3000', credit: '3000', balance: 21000 },
                    { paymentDate: '2026-02-15', orNumber: '', amount: '3500', credit: '3500', balance: 17500 },
                    { paymentDate: '2026-03-15', orNumber: '', amount: '3500', credit: '3500', balance: 14000 }
                ]
            },
            {
                id: 'cln-001',
                branch: 'Calinog',
                paymentMethod: 'cash',
                name: 'Ramon Magsaysay',
                date: '2026-03-01',
                address: 'Simsiman, Calinog, Iloilo',
                phone: '09175551234',
                unit: 'Helmet & Accessories',
                model: 'Evo Spec-V Modular',
                cod: 0,
                grossAmount: 6500,
                term: 'Cash (Full Payment)',
                dueDate: 'FULL PAYMENT CASH',
                ledger: [
                    { paymentDate: '2026-03-01', orNumber: '', amount: '6500', credit: '6500', balance: 0 }
                ]
            }
        ];

        
        window.onload = async function() {
            document.getElementById('current-date-display').innerText = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
            setAdminAuthButtons(false);
            const loginRequested = sessionStorage.getItem('sny_admin_login_requested') === 'true';
            sessionStorage.removeItem('sny_admin_login_requested');

            try {
                if (!loginRequested && !await window.SNYCloud.hasSession()) return;
                cloudSession = await window.SNYCloud.initialize('admin');
                setAdminAuthButtons(true);
                populateBranchControls();
            } catch (error) {
                console.error('Could not connect to Supabase:', error);
                showToast(error.message || 'Could not connect to Supabase.', 'error');
                setAdminAuthButtons(false);
                return;
            }
            
            try {
                SQL = await initSqlJs({
                    locateFile: file => `https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.8.0/${file}`
                });

                
                const savedDbBinary = localStorage.getItem('sny_consolidated_sqlite_binary');
                if (savedDbBinary) {
                    try {
                        const parsedArray = JSON.parse(savedDbBinary);
                        const uint8Array = new Uint8Array(parsedArray);
                        db = new SQL.Database(uint8Array);
                    } catch (e) {
                        console.warn("Could not restore saved DB, creating fresh instance", e);
                        db = new SQL.Database();
                    }
                } else {
                    db = new SQL.Database();
                }

                createTables();
                await loadCustomersFromSQLite();
            } catch (err) {
                console.error("SQLite Initialization Error:", err);
                showToast('Failed to initialize SQLite WebAssembly DB Engine.', 'error');
                if (SQL && !db) {
                    db = new SQL.Database();
                    createTables();
                    loadCustomersFromSQLite();
                }
            }

            const today = new Date().toISOString().split('T')[0];
            document.getElementById('cust-date').value = today;
            document.getElementById('cust-due-date').value = today;
            togglePaymentMethodFields();
            initDefaultFormLedger();
            setupDragAndDrop();
            window.SNYCloud.subscribeToChanges(() => {
                clearTimeout(realtimeRefreshTimeout);
                realtimeRefreshTimeout = setTimeout(loadCustomersFromSQLite, 300);
            }, status => {
                if (status === 'SUBSCRIBED') return;
                console.error(`Supabase live-update channel status: ${status}`);
                if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                    showToast('Live updates disconnected. Check the Supabase Realtime setup.', 'error');
                }
            }, refreshBranchesFromCloud);
            window.setInterval(() => {
                if (!document.hidden) loadCustomersFromSQLite(false);
            }, 10000);
            document.addEventListener('visibilitychange', () => {
                if (!document.hidden) loadCustomersFromSQLite(false);
            });
        };

        
        function createTables() {
            if (!db) return;
            db.run(`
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
            `);

            
            try {
                db.run(`ALTER TABLE customers ADD COLUMN branch TEXT DEFAULT 'Main Branch';`);
            } catch (e) {
                
            }

            db.run(`
                CREATE TABLE IF NOT EXISTS ledger_entries (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    customer_id TEXT,
                    payment_date TEXT,
                    or_number TEXT,
                    amount TEXT,
                    credit TEXT,
                    balance REAL
                );
            `);
            try { db.run(`ALTER TABLE ledger_entries ADD COLUMN or_number TEXT;`); } catch (e) {}
            persistSQLiteLocally();
        }

        
        function persistSQLiteLocally() {
            if (!db) return;
            try {
                const data = db.export();
                const array = Array.from(data);
                localStorage.setItem('sny_consolidated_sqlite_binary', JSON.stringify(array));
            } catch (err) {
                console.error("Failed to persist SQLite DB locally:", err);
            }
        }

        
        async function loadCustomersFromSQLite(showError = true) {
            if (!cloudSession) return;
            try {
                const branchMap = Object.fromEntries(cloudSession.branches.map(branch => [branch.id, branch.name]));
                customers = await window.SNYCloud.getCustomers();
                customers.forEach(customer => {
                    customer.branch = branchMap[customer.branchId] || 'Unknown Branch';
                });
                refreshAllViews();
            } catch (error) {
                console.error('Could not load Supabase customers:', error);
                if (showError) showToast(error.message || 'Could not load shared records.', 'error');
            }
        }

        
        function detectBranchFromAddress(address = '', filename = '') {
            const combined = (address + ' ' + filename).toLowerCase();
            if (combined.includes('dumalag')) return 'Dumalag';
            if (combined.includes('tapaz')) return 'Tapaz';
            if (combined.includes('calinog')) return 'Calinog';
            return 'Main Branch';
        }

        function handleCloudImportFileSelection(event) {
            selectedCloudImportFile = event.target.files && event.target.files[0] || null;
            invalidateCloudImportPreview();
        }

        function invalidateCloudImportPreview() {
            pendingCloudImport = null;
            document.getElementById('cloud-import-backup-confirm').checked = false;
            document.getElementById('cloud-import-confirm-button').classList.add('hidden');
            const preview = document.getElementById('cloud-import-preview');
            preview.classList.add('hidden');
            preview.textContent = '';
        }

        function updateCloudImportCommitButton() {
            const confirmButton = document.getElementById('cloud-import-confirm-button');
            const backupConfirmed = document.getElementById('cloud-import-backup-confirm').checked;
            confirmButton.classList.toggle('hidden', !pendingCloudImport || !backupConfirmed);
        }

        function readSQLiteRows(database, tableName) {
            const statement = database.prepare(`SELECT * FROM "${tableName}"`);
            const rows = [];
            try {
                while (statement.step()) rows.push(statement.getAsObject());
            } finally {
                statement.free();
            }
            return rows;
        }

        function cloudImportText(value) {
            return value === undefined || value === null ? null : String(value);
        }

        function cloudImportNumber(value, fieldName) {
            if (value === undefined || value === null || value === '') return 0;
            const number = Number(value);
            if (!Number.isFinite(number)) throw new Error(`Invalid numeric value in ${fieldName}.`);
            return number;
        }

        function parseSQLiteImport(database) {
            const integrityStatement = database.prepare('PRAGMA integrity_check');
            let integrity;
            try {
                integrity = integrityStatement.step() ? integrityStatement.getAsObject().integrity_check : '';
            } finally {
                integrityStatement.free();
            }
            if (integrity !== 'ok') throw new Error('SQLite integrity check failed.');

            const tableStatement = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'");
            const tables = new Set();
            try {
                while (tableStatement.step()) tables.add(tableStatement.getAsObject().name);
            } finally {
                tableStatement.free();
            }
            if (!tables.has('customers') || !tables.has('ledger_entries')) {
                throw new Error('The SQLite file must contain customers and ledger_entries tables.');
            }

            const sourceCustomers = readSQLiteRows(database, 'customers');
            const sourceLedger = readSQLiteRows(database, 'ledger_entries');
            if (!sourceCustomers.length) throw new Error('The SQLite file has no customers to import.');

            const customerIds = new Set();
            if (sourceCustomers.length > 10000 || sourceLedger.length > 50000) {
                throw new Error('The SQLite file exceeds the 10,000-customer or 50,000-ledger-entry safety limit.');
            }
            const importCustomers = sourceCustomers.map((row, index) => {
                const id = cloudImportText(row.id);
                if (!id || !id.trim()) throw new Error(`Customer row ${index + 1} has no ID.`);
                if (customerIds.has(id)) throw new Error(`Duplicate customer ID in source file: ${id}`);
                customerIds.add(id);
                const paymentMethod = cloudImportText(row.payment_method);
                const name = cloudImportText(row.name);
                if (!paymentMethod || !paymentMethod.trim() || !name || !name.trim()) {
                    throw new Error(`Customer ${id} is missing a name or payment method.`);
                }
                return {
                    id,
                    payment_method: paymentMethod,
                    name,
                    date: cloudImportText(row.date),
                    address: cloudImportText(row.address),
                    phone: cloudImportText(row.phone),
                    unit: cloudImportText(row.unit),
                    model: cloudImportText(row.model),
                    cod: cloudImportNumber(row.cod, `customer ${id} COD`),
                    gross_amount: cloudImportNumber(row.gross_amount, `customer ${id} gross amount`),
                    term: cloudImportText(row.term),
                    due_date: cloudImportText(row.due_date)
                };
            });

            const importLedger = sourceLedger.map((row, index) => {
                const customerId = cloudImportText(row.customer_id);
                if (!customerId || !customerIds.has(customerId)) {
                    throw new Error(`Ledger row ${index + 1} refers to a missing customer.`);
                }
                return {
                    customer_id: customerId,
                    payment_date: cloudImportText(row.payment_date),
                    or_number: cloudImportText(row.or_number) || '',
                    amount: cloudImportText(row.amount),
                    credit: cloudImportText(row.credit),
                    balance: cloudImportNumber(row.balance, `ledger row ${index + 1} balance`)
                };
            });

            const payloadSize = new TextEncoder().encode(JSON.stringify({
                customers: importCustomers,
                ledger: importLedger
            })).length;
            if (payloadSize > 8 * 1024 * 1024) throw new Error('The import payload exceeds the 8 MB safety limit.');
            return { customers: importCustomers, ledger: importLedger };
        }

        function showCloudImportPreview(message) {
            const preview = document.getElementById('cloud-import-preview');
            preview.textContent = message;
            preview.classList.remove('hidden');
        }

        async function previewCloudImport() {
            const previewButton = document.getElementById('cloud-import-preview-button');
            const confirmButton = document.getElementById('cloud-import-confirm-button');
            const branchId = document.getElementById('cloud-import-branch').value;
            document.getElementById('cloud-import-backup-confirm').checked = false;
            confirmButton.classList.add('hidden');
            pendingCloudImport = null;

            if (!cloudSession || !selectedCloudImportFile) {
                showCloudImportPreview('Sign in as an admin and select a SQLite database.');
                return;
            }
            const branch = cloudSession.branches.find(item => item.id === branchId);
            if (!branch) {
                showCloudImportPreview('Select a valid target branch.');
                return;
            }

            previewButton.disabled = true;
            try {
                if (selectedCloudImportFile.size > 20 * 1024 * 1024) {
                    throw new Error('SQLite file exceeds the 20 MB safety limit.');
                }
                const database = new SQL.Database(new Uint8Array(await selectedCloudImportFile.arrayBuffer()));
                let data;
                try {
                    data = parseSQLiteImport(database);
                } finally {
                    database.close();
                }
                const result = await window.SNYCloud.importSQLiteBranch(
                    branch.id, data.customers, data.ledger, false
                );
                if (!result || typeof result !== 'object') throw new Error('The import preview returned an invalid response.');
                if (!result.ready) {
                    const conflicts = Array.isArray(result.conflict_ids) ? result.conflict_ids : [];
                    const shownConflicts = conflicts.slice(0, 20).join(', ');
                    const extra = conflicts.length > 20 ? ` (and ${conflicts.length - 20} more)` : '';
                    showCloudImportPreview(
                        `Import blocked: ${conflicts.length} customer ID(s) already exist. No records were written.\n` +
                        `${shownConflicts}${extra}\nResolve these ID conflicts before trying again.`
                    );
                    return;
                }
                pendingCloudImport = {
                    branch,
                    fileName: selectedCloudImportFile.name,
                    customers: data.customers,
                    ledger: data.ledger
                };
                showCloudImportPreview(
                    `Ready to import ${data.customers.length} customer(s) and ${data.ledger.length} ledger entr${data.ledger.length === 1 ? 'y' : 'ies'} to ${branch.name}.\n` +
                    `No existing customer IDs conflict. Preview writes no data. Confirm your backup below to enable import.`
                );
                updateCloudImportCommitButton();
            } catch (error) {
                console.error('Could not preview SQLite cloud import:', error);
                showCloudImportPreview(`Preview failed: ${error.message || 'Unknown error.'}`);
            } finally {
                previewButton.disabled = false;
            }
        }

        async function confirmCloudImport() {
            if (!cloudSession || !pendingCloudImport) return;
            const confirmButton = document.getElementById('cloud-import-confirm-button');
            if (!document.getElementById('cloud-import-backup-confirm').checked) {
                showCloudImportPreview('Confirm that a current Supabase backup exists before importing.');
                return;
            }
            const pending = pendingCloudImport;
            const confirmed = window.confirm(
                `Import ${pending.customers.length} customers and ${pending.ledger.length} ledger entries from ${pending.fileName} to ${pending.branch.name}?\n\n` +
                'This inserts new records only. Existing records will not be overwritten.'
            );
            if (!confirmed) return;

            confirmButton.disabled = true;
            const previewButton = document.getElementById('cloud-import-preview-button');
            const branchSelect = document.getElementById('cloud-import-branch');
            const fileInput = document.getElementById('cloud-import-file');
            previewButton.disabled = true;
            branchSelect.disabled = true;
            fileInput.disabled = true;
            try {
                const result = await window.SNYCloud.importSQLiteBranch(
                    pending.branch.id, pending.customers, pending.ledger, true
                );
                if (!result || result.ready !== true || result.imported !== true) {
                    const conflicts = result && Array.isArray(result.conflict_ids) ? result.conflict_ids : [];
                    if (conflicts.length) {
                        pendingCloudImport = null;
                        confirmButton.classList.add('hidden');
                        showCloudImportPreview(`Import blocked: ${conflicts.length} customer ID(s) appeared after preview. No records were written.\n${conflicts.slice(0, 20).join(', ')}`);
                        return;
                    }
                    throw new Error('The database did not confirm the import.');
                }
                pendingCloudImport = null;
                selectedCloudImportFile = null;
                document.getElementById('cloud-import-backup-confirm').checked = false;
                document.getElementById('cloud-import-file').value = '';
                confirmButton.classList.add('hidden');
                showCloudImportPreview(
                    `Import complete: ${result.customer_count} customer(s) and ${result.ledger_count} ledger entr${result.ledger_count === 1 ? 'y' : 'ies'} added to ${pending.branch.name}.`
                );
                await loadCustomersFromSQLite();
                showToast(`Imported ${result.customer_count} customers to ${pending.branch.name}.`, 'success');
            } catch (error) {
                console.error('Could not import SQLite database to Supabase:', error);
                showCloudImportPreview(`Import failed. No partial import was committed: ${error.message || 'Unknown error.'}`);
                showToast(error.message || 'Could not import the SQLite database.', 'error');
            } finally {
                confirmButton.disabled = false;
                previewButton.disabled = false;
                branchSelect.disabled = false;
                fileInput.disabled = false;
            }
        }

        
        async function handleFormSubmit(event) {
            event.preventDefault();

            if (!db) {
                if (SQL) {
                    db = new SQL.Database();
                    createTables();
                } else {
                    showToast('Database engine is not ready.', 'error');
                    return;
                }
            }

            let id = document.getElementById('customer-id').value;
            const branch = document.getElementById('cust-branch').value || 'Main Branch';
            if (!id) id = 'soa-' + branch.substring(0, 3).toLowerCase() + '-' + Math.random().toString(36).substr(2, 6);

            const paymentMethod = document.getElementById('cust-payment-method').value;
            const name = document.getElementById('cust-name').value.trim();
            const date = document.getElementById('cust-date').value;
            const address = document.getElementById('cust-address').value.trim();
            const phone = document.getElementById('cust-phone').value.trim();
            const unit = document.getElementById('cust-unit').value.trim();
            const model = document.getElementById('cust-model').value.trim();
            const grossAmount = parseFloat(document.getElementById('cust-gross').value) || 0;

            let cod = 0;
            let term = 'Cash (Full Payment)';
            let dueDate = 'FULL PAYMENT CASH';
            let cleanLedger = [];

            if (paymentMethod === '6months') {
                cod = parseFloat(document.getElementById('cust-cod').value) || 0;
                term = '6 Months Installment Plan';
                dueDate = document.getElementById('cust-due-date').value;
                cleanLedger = formLedgerState.map(r => ({
                    paymentDate: r.paymentDate,
                    orNumber: r.orNumber || '',
                    amount: r.amount,
                    credit: r.credit,
                    balance: parseFloat(r.balance) || 0
                }));
            } else {
                cleanLedger = [{ paymentDate: date, orNumber: '', amount: grossAmount.toString(), credit: grossAmount.toString(), balance: 0 }];
            }

            try {
                const selectedBranch = cloudSession.branches.find(item => item.name === branch);
                if (!selectedBranch) throw new Error('Select a valid branch.');
                await window.SNYCloud.saveCustomer(selectedBranch.id, {
                    id, paymentMethod, name, date, address, phone, unit, model, cod, grossAmount, term, dueDate
                }, cleanLedger);
                await loadCustomersFromSQLite();
            } catch (error) {
                console.error('Could not save Supabase customer:', error);
                showToast(error.message || 'Could not save the shared record.', 'error');
                return;
            }
            resetForm();
            showToast(`SOA Statement stored for ${name} [${branch}]`, 'success');
            switchTab('customer-search');
        }

        
        function setupDragAndDrop() {
            const dropZone = document.getElementById('drop-zone');
            if (!dropZone) return;

            ['dragenter', 'dragover'].forEach(eventName => {
                dropZone.addEventListener(eventName, (e) => { e.preventDefault(); dropZone.classList.add('border-amber-400', 'bg-amber-950/20'); }, false);
            });
            ['dragleave', 'drop'].forEach(eventName => {
                dropZone.addEventListener(eventName, (e) => { e.preventDefault(); dropZone.classList.remove('border-amber-400', 'bg-amber-950/20'); }, false);
            });
            dropZone.addEventListener('drop', (e) => {
                const dt = e.dataTransfer;
                const files = dt.files;
                if (files && files.length) {
                    document.getElementById('multi-branch-file-input').files = files;
                    handleMultiBranchFiles({ target: { files: files } });
                }
            });
        }

        async function handleMultiBranchFiles(event) {
            const files = Array.from(event.target.files);
            if (!files.length) return;

            const logContainer = document.getElementById('import-log-container');
            const logMessages = document.getElementById('import-log-messages');
            const logStatus = document.getElementById('log-status-text');
            
            logContainer.classList.remove('hidden');
            logMessages.innerHTML = '';
            logStatus.innerText = `Consolidating ${files.length} branch file(s)...`;

            let totalImported = 0;
            const defaultTag = document.getElementById('default-import-branch-tag').value;
            const strategy = document.getElementById('import-conflict-strategy').value;

            for (let i = 0; i < files.length; i++) {
                const file = files[i];
                let inferredBranch = defaultTag === 'AUTO' ? detectBranchFromAddress('', file.name) : defaultTag;
                
                appendImportLog(`-> Reading file: ${file.name} (Branch Tag: ${inferredBranch})`, 'text-cyan-400');

                try {
                    if (file.name.endsWith('.db') || file.name.endsWith('.sqlite') || file.name.endsWith('.sqlite3')) {
                        const importedCount = await processSQLiteBranchFile(file, inferredBranch, strategy);
                        totalImported += importedCount;
                        appendImportLog(`  ✓ Merged ${importedCount} record(s) from SQLite database.`, 'text-emerald-400');
                    } else if (file.name.endsWith('.json')) {
                        const importedCount = await processJSONBranchFile(file, inferredBranch, strategy);
                        totalImported += importedCount;
                        appendImportLog(`  ✓ Merged ${importedCount} record(s) from JSON dataset.`, 'text-emerald-400');
                    } else {
                        appendImportLog(`  ! Skipped unsupported format for ${file.name}.`, 'text-amber-400');
                    }
                } catch (err) {
                    console.error("Branch import error:", err);
                    appendImportLog(`  ✗ Failed to process ${file.name}: ${err.message}`, 'text-rose-400');
                }
            }

            persistSQLiteLocally();
            loadCustomersFromSQLite();
            logStatus.innerText = `Consolidation Complete! Total merged: ${totalImported} account(s).`;
            showToast(`Successfully consolidated ${totalImported} accounts from branch files!`, 'success');
        }

        function processSQLiteBranchFile(file, defaultBranch, strategy) {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = function() {
                    try {
                        const uInt8Array = new Uint8Array(reader.result);
                        const tempDb = new SQL.Database(uInt8Array);
                        let count = 0;

                        const custStmt = tempDb.prepare("SELECT * FROM customers");
                        while (custStmt.step()) {
                            const c = custStmt.getAsObject();
                            const branch = defaultBranch !== 'AUTO' ? defaultBranch : (c.branch || detectBranchFromAddress(c.address, file.name));
                            
                            let targetId = c.id;
                            if (strategy === 'MERGE_RETAIN') {
                                targetId = `${branch.substring(0,3).toLowerCase()}_${c.id}`;
                            }

                            db.run(`
                                INSERT OR REPLACE INTO customers 
                                (id, branch, payment_method, name, date, address, phone, unit, model, cod, gross_amount, term, due_date)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                            `, [targetId, branch, c.payment_method || '6months', c.name, c.date, c.address, c.phone, c.unit, c.model, c.cod, c.gross_amount, c.term, c.due_date]);

                            
                            try {
                                const ledgerStmt = tempDb.prepare("SELECT * FROM ledger_entries WHERE customer_id = ?");
                                ledgerStmt.bind([c.id]);
                                
                                db.run("DELETE FROM ledger_entries WHERE customer_id = ?", [targetId]);
                                while (ledgerStmt.step()) {
                                    const l = ledgerStmt.getAsObject();
                                    db.run(`
                                        INSERT INTO ledger_entries (customer_id, payment_date, or_number, amount, credit, balance)
                                        VALUES (?, ?, ?, ?, ?, ?)
                                    `, [targetId, l.payment_date, l.or_number || '', l.amount, l.credit, l.balance]);
                                }
                                ledgerStmt.free();
                            } catch (le) {
                                console.warn("Ledger query warning:", le);
                            }

                            count++;
                        }
                        custStmt.free();
                        resolve(count);
                    } catch (err) {
                        reject(err);
                    }
                };
                reader.onerror = () => reject(new Error('File reading failed.'));
                reader.readAsArrayBuffer(file);
            });
        }

        function processJSONBranchFile(file, defaultBranch, strategy) {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = function() {
                    try {
                        const data = JSON.parse(reader.result);
                        const list = Array.isArray(data) ? data : [data];
                        let count = 0;

                        list.forEach(c => {
                            const branch = defaultBranch !== 'AUTO' ? defaultBranch : (c.branch || detectBranchFromAddress(c.address, file.name));
                            let targetId = c.id || ('json_' + Math.random().toString(36).substr(2, 6));
                            if (strategy === 'MERGE_RETAIN') targetId = `${branch.substring(0,3).toLowerCase()}_${targetId}`;

                            db.run(`
                                INSERT OR REPLACE INTO customers 
                                (id, branch, payment_method, name, date, address, phone, unit, model, cod, gross_amount, term, due_date)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                            `, [targetId, branch, c.paymentMethod || c.payment_method || '6months', c.name, c.date, c.address, c.phone, c.unit, c.model, c.cod || 0, c.grossAmount || c.gross_amount || 0, c.term || '6 Months Installment Plan', c.dueDate || c.due_date]);

                            db.run("DELETE FROM ledger_entries WHERE customer_id = ?", [targetId]);
                            if (c.ledger && Array.isArray(c.ledger)) {
                                c.ledger.forEach(l => {
                                    db.run(`
                                        INSERT INTO ledger_entries (customer_id, payment_date, or_number, amount, credit, balance)
                                        VALUES (?, ?, ?, ?, ?, ?)
                                    `, [targetId, l.paymentDate || l.payment_date, l.orNumber || l.or_number || '', l.amount, l.credit, l.balance]);
                                });
                            }
                            count++;
                        });
                        resolve(count);
                    } catch (e) {
                        reject(e);
                    }
                };
                reader.readAsText(file);
            });
        }

        function injectSampleBranchData() {
            if (!db) return;
            sampleBranchSeedData.forEach(c => {
                db.run(`
                    INSERT OR REPLACE INTO customers 
                    (id, branch, payment_method, name, date, address, phone, unit, model, cod, gross_amount, term, due_date)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `, [c.id, c.branch, c.paymentMethod, c.name, c.date, c.address, c.phone, c.unit, c.model, c.cod, c.grossAmount, c.term, c.dueDate]);

                db.run("DELETE FROM ledger_entries WHERE customer_id = ?", [c.id]);
                c.ledger.forEach(l => {
                    db.run(`
                        INSERT INTO ledger_entries (customer_id, payment_date, or_number, amount, credit, balance)
                        VALUES (?, ?, ?, ?, ?, ?)
                    `, [c.id, l.paymentDate, l.orNumber || '', l.amount, l.credit, l.balance]);
                });
            });

            persistSQLiteLocally();
            loadCustomersFromSQLite();
            showToast('Sample Dumalag, Tapaz, & Calinog accounts added!', 'success');
        }

        
        function deleteCustomer(id) {
            const cust = customers.find(c => c.id === id);
            if (!cust) return;

            showModal('Delete Account Record', `Are you sure you want to permanently delete the statement for ${cust.name} [${cust.branch}]?`, () => {
                (async () => {
                    try {
                        const branch = cloudSession.branches.find(item => item.name === cust.branch);
                        if (!branch) throw new Error('Could not resolve the customer branch.');
                        await window.SNYCloud.deleteCustomer(branch.id, id);
                        await loadCustomersFromSQLite();
                        showToast('Record removed from the shared database.', 'info');
                    } catch (error) {
                        console.error('Could not delete Supabase customer:', error);
                        showToast(error.message || 'Could not delete the shared record.', 'error');
                    }
                })();
            });
        }

        
        function exportSQLiteDatabase() {
            if (!db) return;
            const binaryArray = db.export();
            const blob = new Blob([binaryArray], { type: 'application/x-sqlite3' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `store_ni_yuhan_consolidated_main_${new Date().toISOString().split('T')[0]}.db`;
            a.click();
            showToast('Consolidated SQLite (.db) database file exported!', 'success');
        }

        
        function calculateFinancialSummary() {
            let totalReceivables = 0;
            let totalCollectibles = 0;
            const branchCounts = new Map(cloudSession.branches.map(branch => [branch.name, 0]));

            customers.forEach(cust => {
                const branchName = cust.branch || 'Unknown Branch';
                branchCounts.set(branchName, (branchCounts.get(branchName) || 0) + 1);

                const isCash = cust.paymentMethod === 'cash';
                const downPayment = parseFloat(cust.cod) || 0;
                let creditPaidSum = 0;

                if (cust.ledger && cust.ledger.length > 0) {
                    cust.ledger.forEach(row => { creditPaidSum += (parseFloat(row.credit) || 0); });
                }

                const customerReceivable = isCash ? (parseFloat(cust.grossAmount) || 0) : (downPayment + creditPaidSum);
                totalReceivables += customerReceivable;

                const latestBalance = isCash ? 0 : ((cust.ledger && cust.ledger.length > 0) ? cust.ledger[cust.ledger.length - 1].balance : ((parseFloat(cust.grossAmount) || 0) - downPayment));
                totalCollectibles += (latestBalance > 0 ? latestBalance : 0);
            });

            document.getElementById('summary-total-receivables').innerText = formatCurrency(totalReceivables);
            document.getElementById('summary-total-collectibles').innerText = formatCurrency(totalCollectibles);
            updateBranchBadges(branchCounts);
        }

        function refreshAllViews() {
            renderCustomerGrid();
            renderAddressDirectory();
            populateAuditAccountDropdown();
            document.getElementById('sidebar-total-count').innerText = `${customers.length} Account(s)`;
            calculateFinancialSummary();
        }

        function switchTab(tabId) {
            document.querySelectorAll('.tab-content').forEach(tab => tab.classList.add('hidden'));
            document.querySelectorAll('.nav-btn').forEach(btn => {
                btn.className = "nav-btn w-full flex items-center gap-3.5 px-4 py-3 rounded-xl font-medium text-sm text-slate-400 hover:text-slate-100 hover:bg-slate-900/60 transition-all duration-200";
            });
            
            const targetTab = document.getElementById(`tab-${tabId}`);
            if (targetTab) targetTab.classList.remove('hidden');

            const activeBtn = document.getElementById(`nav-${tabId}`);
            if (activeBtn) {
                activeBtn.className = "nav-btn w-full flex items-center gap-3.5 px-4 py-3 rounded-xl font-bold text-sm bg-gradient-to-r from-brand-600 to-indigo-600 text-white shadow-lg shadow-indigo-600/30 transition-all duration-200";
            }

            const titleMap = {
                'customer-search': '<i class="fa-solid fa-users-viewfinder text-amber-400"></i> Customer Directory & SOA Statements',
                'consolidate-data': '<i class="fa-solid fa-object-group text-cyan-400"></i> Multi-Branch Consolidation Engine',
                'add-customer': '<i class="fa-solid fa-file-signature text-amber-400"></i> Statement Entry Form',
                'address-directory': '<i class="fa-solid fa-map-location-dot text-amber-400"></i> Address Directory',
                'monthly-audit': '<i class="fa-solid fa-receipt text-amber-400"></i> Monthly Audit & Printable Statement'
            };
            if (titleMap[tabId]) {
                document.getElementById('page-title').innerHTML = titleMap[tabId];
            }

            if (tabId === 'customer-search') renderCustomerGrid();
            if (tabId === 'address-directory') renderAddressDirectory();
            if (tabId === 'monthly-audit') loadSelectedAccountForPrint();
        }

        function togglePaymentMethodFields() {
            const method = document.getElementById('cust-payment-method').value;
            const isCash = method === 'cash';
            document.getElementById('cod-container').style.display = isCash ? 'none' : 'block';
            document.getElementById('due-date-container').style.display = isCash ? 'none' : 'block';
            document.getElementById('ledger-section-container').style.display = isCash ? 'none' : 'block';
            document.getElementById('cust-term').value = isCash ? 'Cash (Full Payment)' : '6 Months Installment Plan';
            if (isCash) document.getElementById('cust-cod').value = '0';
            recalculateLedgerFromForm();
        }

        function initDefaultFormLedger() {
            formLedgerState = [{ paymentDate: new Date().toISOString().split('T')[0], orNumber: '', amount: '', credit: '', balance: 0 }];
            renderFormLedgerTable();
            recalculateLedgerFromForm();
        }

        function addFormLedgerRow() {
            formLedgerState.push({ paymentDate: new Date().toISOString().split('T')[0], orNumber: '', amount: '', credit: '', balance: 0 });
            renderFormLedgerTable();
            recalculateLedgerFromForm();
        }

        function removeFormLedgerRow(index) {
            if (formLedgerState.length <= 1) initDefaultFormLedger();
            else formLedgerState.splice(index, 1);
            renderFormLedgerTable();
            recalculateLedgerFromForm();
        }

        function updateFormLedgerRow(index, field, value) {
            if (!formLedgerState[index]) return;
            formLedgerState[index][field] = value;
            recalculateLedgerFromForm();
        }

        function recalculateLedgerFromForm() {
            const method = document.getElementById('cust-payment-method').value;
            const gross = parseFloat(document.getElementById('cust-gross').value) || 0;

            if (method === 'cash') {
                formLedgerState = [{ paymentDate: document.getElementById('cust-date').value || new Date().toISOString().split('T')[0], orNumber: '', amount: gross.toString(), credit: gross.toString(), balance: 0 }];
            } else {
                const cod = parseFloat(document.getElementById('cust-cod').value) || 0;
                let runningBalance = gross - cod;

                formLedgerState.forEach((row, idx) => {
                    const creditVal = parseFloat(row.credit) || 0;
                    runningBalance -= creditVal;
                    row.balance = runningBalance < 0 ? 0 : runningBalance;
                    const balanceCell = document.getElementById(`ledger-balance-${idx}`);
                    if (balanceCell) {
                        balanceCell.innerText = formatCurrency(row.balance);
                        balanceCell.className = `p-3 text-right font-bold font-mono ${row.balance === 0 ? 'text-emerald-400' : 'text-amber-400'}`;
                    }
                });
            }
        }

        function renderFormLedgerTable() {
            const tbody = document.getElementById('form-ledger-body');
            if (!tbody) return;
            tbody.innerHTML = formLedgerState.map((row, idx) => `
                <tr class="hover:bg-slate-900/50 transition-colors">
                    <td class="p-3"><input type="date" value="${row.paymentDate}" onchange="updateFormLedgerRow(${idx}, 'paymentDate', this.value)" class="bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-100 input-focus-effect focus:outline-none"></td>
                    <td class="p-3"><input type="text" placeholder="OR #" value="${escapeHtml(row.orNumber || '')}" oninput="updateFormLedgerRow(${idx}, 'orNumber', this.value)" class="w-28 bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-100 input-focus-effect focus:outline-none font-mono"></td>
                    <td class="p-3"><input type="text" placeholder="0.00" value="${row.amount || ''}" oninput="updateFormLedgerRow(${idx}, 'amount', this.value)" class="w-32 bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-100 input-focus-effect focus:outline-none font-mono"></td>
                    <td class="p-3"><input type="text" placeholder="0.00" value="${row.credit || ''}" oninput="updateFormLedgerRow(${idx}, 'credit', this.value)" class="w-32 bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-100 input-focus-effect focus:outline-none font-mono"></td>
                    <td id="ledger-balance-${idx}" class="p-3 text-right font-bold font-mono ${row.balance === 0 ? 'text-emerald-400' : 'text-amber-400'}">${formatCurrency(row.balance)}</td>
                    <td class="p-3 text-center"><button type="button" onclick="removeFormLedgerRow(${idx})" class="text-rose-400 hover:text-rose-300 p-1.5 rounded-lg hover:bg-rose-950/30 transition"><i class="fa-solid fa-trash-can"></i></button></td>
                </tr>
            `).join('');
        }

        
        function renderCustomerGrid() {
            const grid = document.getElementById('customer-grid');
            const query = document.getElementById('search-name-input').value.toLowerCase().trim();
            const selectedBranch = document.getElementById('branch-filter-select').value;

            document.getElementById('active-branch-indicator').innerText = selectedBranch === 'ALL' ? 'All Branches Consolidated' : `${selectedBranch} Branch`;

            let list = customers;

            if (selectedBranch !== 'ALL') {
                list = list.filter(c => (c.branch || 'Main Branch') === selectedBranch);
            }

            if (query) {
                list = list.filter(c => c.name.toLowerCase().includes(query) || c.unit.toLowerCase().includes(query) || c.address.toLowerCase().includes(query) || c.model.toLowerCase().includes(query));
            }

            document.getElementById('search-count').innerText = list.length;

            if (list.length === 0) {
                grid.innerHTML = `<div class="col-span-full text-center py-16 glass-panel rounded-3xl border border-slate-800"><i class="fa-solid fa-folder-open text-4xl text-slate-600 mb-3 block"></i><p class="text-sm text-slate-400 font-medium">No matching SOA customer statements found in database.</p></div>`;
                return;
            }

            grid.innerHTML = list.map(c => {
                const isCash = c.paymentMethod === 'cash';
                const latestBalance = isCash ? 0 : ((c.ledger && c.ledger.length) ? c.ledger[c.ledger.length - 1].balance : (c.grossAmount - c.cod));
                const isPaid = latestBalance <= 0;
                const branchName = c.branch || 'Main Branch';
                const branchBadgeStyle = getBranchBadgeStyle(branchName);

                let totalCreditPaid = 0;
                if (c.ledger && c.ledger.length) c.ledger.forEach(r => totalCreditPaid += (parseFloat(r.credit) || 0));
                const accountReceivable = isCash ? c.grossAmount : ((parseFloat(c.cod) || 0) + totalCreditPaid);

                return `
                <div class="glass-card p-6 rounded-3xl border ${isPaid ? 'border-emerald-500/40 shadow-glow-emerald bg-gradient-to-br from-emerald-950/20 via-slate-900/60 to-slate-900' : 'border-slate-800'} flex flex-col justify-between space-y-4 relative overflow-hidden group">
                    <div>
                        <div class="flex justify-between items-start mb-1.5 gap-2">
                            <h4 class="font-bold text-slate-100 text-base group-hover:text-amber-300 transition-colors flex items-center gap-2 truncate">
                                <i class="fa-solid fa-user-circle text-amber-400 shrink-0"></i> <span class="truncate">${escapeHtml(c.name)}</span>
                            </h4>
                            <span class="shrink-0 px-2.5 py-0.5 ${branchBadgeStyle} text-[10px] font-bold rounded-full border shadow-sm">
                                <i class="fa-solid fa-code-branch text-[9px] mr-1"></i>${escapeHtml(branchName)}
                            </span>
                        </div>

                        <div class="flex flex-wrap items-center gap-2 mb-3">
                            <span class="text-[10px] font-mono text-slate-400 bg-slate-950/80 px-2.5 py-0.5 rounded-md border border-slate-800">Date: ${escapeHtml(c.date)}</span>
                            <span class="text-[10px] font-bold px-2.5 py-0.5 rounded-md ${isCash ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20' : 'bg-indigo-500/10 text-indigo-300 border border-indigo-500/20'}">${escapeHtml(c.term)}</span>
                            ${isPaid ? `<span class="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold px-2 py-0.5 rounded-md"><i class="fa-solid fa-check"></i> PAID IN FULL</span>` : ''}
                        </div>

                        <p class="text-xs text-slate-400 mb-1 flex items-center gap-2"><i class="fa-solid fa-phone text-slate-500"></i> ${escapeHtml(c.phone)}</p>
                        <p class="text-xs text-slate-400 mb-4 flex items-center gap-2"><i class="fa-solid fa-location-dot text-amber-500/80"></i> ${escapeHtml(c.address)}</p>
                        
                        <div class="bg-slate-950/80 p-3.5 rounded-2xl border ${isPaid ? 'border-emerald-500/20' : 'border-slate-800/80'} space-y-2.5 text-xs shadow-inner">
                            <div class="flex justify-between items-center"><span class="text-slate-400">Unit / Model:</span><span class="font-semibold text-slate-200">${escapeHtml(c.unit)} (${escapeHtml(c.model)})</span></div>
                            <div class="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/80">
                                <div><span class="text-[10px] text-slate-400 block font-medium">Gross Amount</span><span class="font-bold text-indigo-300 font-mono">${formatCurrency(c.grossAmount)}</span></div>
                                <div><span class="text-[10px] text-slate-400 block font-medium">COD / Down</span><span class="font-bold text-amber-400 font-mono">${isCash ? '₱0.00' : formatCurrency(c.cod)}</span></div>
                                <div class="col-span-2 flex justify-between pt-1.5 border-t border-slate-800/80"><span class="text-[10px] text-emerald-400 font-medium">Receivable Paid:</span><span class="font-bold text-emerald-400 font-mono">${formatCurrency(accountReceivable)}</span></div>
                                <div class="col-span-2 flex justify-between pt-1 border-t border-slate-800/80 items-center">
                                    <span class="text-[10px] text-amber-400 font-medium">Collectible Balance:</span>
                                    <span class="font-black ${isPaid ? 'text-emerald-400 font-extrabold bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/30' : 'text-amber-400'} font-mono">
                                        ${isPaid ? '₱0.00 (PAID)' : formatCurrency(latestBalance)}
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div class="flex items-center justify-between pt-3 border-t border-slate-800/80">
                        <button data-customer-action="print" data-customer-id="${escapeHtml(c.id)}" class="px-3.5 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 text-xs font-bold flex items-center gap-1.5 transition active:scale-95">
                            <i class="fa-solid fa-print"></i> SOA Print
                        </button>
                        <div class="flex gap-2">
                            <button data-customer-action="edit" data-customer-id="${escapeHtml(c.id)}" class="p-2 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl transition border border-slate-700 active:scale-95"><i class="fa-solid fa-pen-to-square"></i></button>
                            <button data-customer-action="delete" data-customer-id="${escapeHtml(c.id)}" class="p-2 text-xs text-rose-400 hover:text-rose-300 bg-rose-950/40 rounded-xl border border-rose-800/30 transition active:scale-95"><i class="fa-solid fa-trash"></i></button>
                        </div>
                    </div>
                </div>`;
            }).join('');

            grid.onclick = event => {
                const button = event.target instanceof Element
                    ? event.target.closest('button[data-customer-action]')
                    : null;
                if (!button || !grid.contains(button)) return;

                const customerId = button.dataset.customerId;
                switch (button.dataset.customerAction) {
                    case 'print':
                        openPrintTabForAccount(customerId);
                        break;
                    case 'edit':
                        editCustomer(customerId);
                        break;
                    case 'delete':
                        deleteCustomer(customerId);
                        break;
                }
            };
        }

        function getBranchBadgeStyle(branch) {
            switch(branch) {
                case 'Dumalag': return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
                case 'Tapaz': return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30';
                case 'Calinog': return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
                default: return 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30';
            }
        }

        function filterCustomers() {
            renderCustomerGrid();
        }

        function renderAddressDirectory() {
            const container = document.getElementById('address-groups-container');
            const selectedBranch = document.getElementById('address-branch-filter').value;

            let filteredCusts = customers;
            if (selectedBranch !== 'ALL') {
                filteredCusts = customers.filter(c => (c.branch || 'Main Branch') === selectedBranch);
            }

            const groups = {};
            filteredCusts.forEach(c => {
                const addr = c.address.trim();
                if (!groups[addr]) groups[addr] = [];
                groups[addr].push(c);
            });

            const addresses = Object.keys(groups);
            document.getElementById('address-count').innerText = addresses.length;

            if (addresses.length === 0) {
                container.innerHTML = `<div class="text-center py-16 glass-panel rounded-3xl border border-slate-800"><i class="fa-solid fa-map-location-dot text-4xl text-slate-600 mb-3 block"></i><p class="text-sm text-slate-400 font-medium">No locations available.</p></div>`;
                return;
            }

            container.innerHTML = addresses.map(addr => {
                let locationReceivables = 0;
                let locationCollectibles = 0;

                groups[addr].forEach(c => {
                    const isCash = c.paymentMethod === 'cash';
                    const downPayment = parseFloat(c.cod) || 0;
                    let creditPaidSum = 0;
                    if (c.ledger && c.ledger.length) c.ledger.forEach(r => creditPaidSum += (parseFloat(r.credit) || 0));

                    locationReceivables += isCash ? parseFloat(c.grossAmount) || 0 : (downPayment + creditPaidSum);
                    const bal = isCash ? 0 : ((c.ledger && c.ledger.length) ? c.ledger[c.ledger.length - 1].balance : (parseFloat(c.grossAmount) || 0) - downPayment);
                    locationCollectibles += bal > 0 ? bal : 0;
                });

                return `
                <div class="glass-panel rounded-3xl border border-slate-800/80 overflow-hidden shadow-lg">
                    <div class="p-4 md:p-5 bg-slate-950/70 flex flex-col sm:flex-row items-start sm:items-center justify-between border-b border-slate-800 gap-3">
                        <h4 class="font-extrabold text-slate-100 text-sm flex items-center gap-2"><i class="fa-solid fa-location-dot text-amber-400"></i> ${escapeHtml(addr)}</h4>
                        <div class="flex flex-wrap items-center gap-3 text-xs font-mono">
                            <span class="text-emerald-400 font-semibold">Paid: ${formatCurrency(locationReceivables)}</span>
                            <span class="text-amber-400 font-semibold">Bal: ${formatCurrency(locationCollectibles)}</span>
                            <span class="bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 px-3 py-0.5 rounded-full font-sans font-bold">${groups[addr].length} Account(s)</span>
                        </div>
                    </div>
                    <div class="p-4 md:p-5 divide-y divide-slate-800/60">
                        ${groups[addr].map(c => {
                            const isCash = c.paymentMethod === 'cash';
                            const latestBal = isCash ? 0 : ((c.ledger && c.ledger.length) ? c.ledger[c.ledger.length - 1].balance : (c.grossAmount - c.cod));
                            const isCustPaid = latestBal <= 0;
                            const bBadge = getBranchBadgeStyle(c.branch || 'Main Branch');
                            return `
                            <div class="py-3 flex justify-between items-center text-xs hover:bg-slate-900/30 px-2 rounded-xl transition">
                                <div class="flex items-center gap-2">
                                    <span class="font-bold text-slate-200">${escapeHtml(c.name)}</span>
                                    <span class="px-2 py-0.5 ${bBadge} text-[9px] font-bold rounded-full">${escapeHtml(c.branch || 'Main Branch')}</span>
                                    ${isCustPaid ? `<span class="px-2 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[9px] font-bold rounded-md uppercase tracking-wider"><i class="fa-solid fa-check"></i> PAID</span>` : ''}
                                </div>
                                <div class="font-mono text-amber-400 font-medium">${escapeHtml(c.unit)} (${escapeHtml(c.model)})</div>
                            </div>
                            `;
                        }).join('')}
                    </div>
                </div>`;
            }).join('');
        }

        function filterAddresses() {
            const query = document.getElementById('search-address-input').value.toLowerCase().trim();
            renderAddressDirectory();
            if (query) {
                const cards = document.getElementById('address-groups-container').children;
                for (let card of cards) card.style.display = card.innerText.toLowerCase().includes(query) ? 'block' : 'none';
            }
        }

        function populateAuditAccountDropdown() {
            const select = document.getElementById('audit-account-select');
            const branchFilter = document.getElementById('audit-branch-filter').value;

            let filteredList = customers;
            if (branchFilter !== 'ALL') {
                filteredList = customers.filter(c => (c.branch || 'Main Branch') === branchFilter);
            }

            if (filteredList.length === 0) select.innerHTML = `<option value="">No Statement Accounts Available</option>`;
            else select.innerHTML = filteredList.map(c => {
                const isCash = c.paymentMethod === 'cash';
                const latestBal = isCash ? 0 : ((c.ledger && c.ledger.length) ? c.ledger[c.ledger.length - 1].balance : (c.grossAmount - c.cod));
                const paidTag = latestBal <= 0 ? ' [PAID]' : '';
                return `<option value="${escapeHtml(c.id)}">[${escapeHtml(c.branch || 'Main')}] ${escapeHtml(c.name)}${paidTag} - ${escapeHtml(c.unit)}</option>`;
            }).join('');
            loadSelectedAccountForPrint();
        }

        function openPrintTabForAccount(id) {
            switchTab('monthly-audit');
            const cust = customers.find(c => c.id === id);
            if (cust) {
                document.getElementById('audit-branch-filter').value = 'ALL';
                populateAuditAccountDropdown();
                document.getElementById('audit-account-select').value = id;
                loadSelectedAccountForPrint();
            }
        }

        function loadSelectedAccountForPrint() {
            const id = document.getElementById('audit-account-select').value;
            const cust = customers.find(c => c.id === id);
            if (!cust) return;

            const isCash = cust.paymentMethod === 'cash';
            const latestBal = isCash ? 0 : ((cust.ledger && cust.ledger.length) ? cust.ledger[cust.ledger.length - 1].balance : (cust.grossAmount - cust.cod));
            const isPaid = latestBal <= 0;

            const stamp = document.getElementById('soa-print-status-stamp');
            if (stamp) {
                if (isPaid) stamp.classList.remove('hidden');
                else stamp.classList.add('hidden');
            }

            document.getElementById('soa-print-branch-badge').innerText = (cust.branch || 'Main Branch').toUpperCase() + ' BRANCH';
            document.getElementById('soa-print-name').innerText = cust.name;
            document.getElementById('soa-print-date').innerText = cust.date;
            document.getElementById('soa-print-address').innerText = cust.address;
            document.getElementById('soa-print-phone').innerText = cust.phone;
            document.getElementById('soa-print-unit').innerText = cust.unit;
            document.getElementById('soa-print-model').innerText = cust.model;
            document.getElementById('soa-print-cod').innerText = isCash ? 'N/A (Cash)' : formatCurrency(cust.cod);
            document.getElementById('soa-print-gross').innerText = formatCurrency(cust.grossAmount);
            document.getElementById('soa-print-term').innerText = cust.term;
            document.getElementById('soa-print-due').innerText = isCash ? 'FULL PAYMENT CASH' : cust.dueDate;

            const tbody = document.getElementById('soa-print-ledger-body');
            const ledgerRows = isCash ? [{ paymentDate: cust.date, orNumber: '', amount: cust.grossAmount, credit: cust.grossAmount, balance: 0 }] : (cust.ledger || []);
            let html = ledgerRows.map(row => `
                <tr class="h-9">
                    <td class="p-2.5 border border-slate-400 font-mono">${row.paymentDate}</td>
                    <td class="p-2.5 border border-slate-400 font-mono">${escapeHtml(row.orNumber || '')}</td>
                    <td class="p-2.5 border border-slate-400 font-bold">${formatCurrency(row.amount)}</td>
                    <td class="p-2.5 border border-slate-400 font-bold">${formatCurrency(row.credit)}</td>
                    <td class="p-2.5 border border-slate-400 font-bold font-mono ${row.balance <= 0 ? 'text-emerald-700' : ''}">${formatCurrency(row.balance)} ${row.balance <= 0 ? '(PAID)' : ''}</td>
                </tr>
            `).join('');

            for (let i = ledgerRows.length; i < 10; i++) {
                html += `<tr class="h-9"><td class="p-2.5 border border-slate-300"></td><td class="p-2.5 border border-slate-300"></td><td class="p-2.5 border border-slate-300"></td><td class="p-2.5 border border-slate-300"></td><td class="p-2.5 border border-slate-300"></td></tr>`;
            }
            tbody.innerHTML = html;
        }

        function editCustomer(id) {
            const cust = customers.find(c => c.id === id);
            if (!cust) return;

            document.getElementById('customer-id').value = cust.id;
            document.getElementById('cust-branch').value = cust.branch || 'Main Branch';
            document.getElementById('cust-payment-method').value = cust.paymentMethod || '6months';
            togglePaymentMethodFields();

            document.getElementById('cust-name').value = cust.name;
            document.getElementById('cust-date').value = cust.date;
            document.getElementById('cust-address').value = cust.address;
            document.getElementById('cust-phone').value = cust.phone;
            document.getElementById('cust-unit').value = cust.unit;
            document.getElementById('cust-model').value = cust.model;
            document.getElementById('cust-cod').value = cust.cod;
            document.getElementById('cust-gross').value = cust.grossAmount;
            if (cust.paymentMethod === '6months') document.getElementById('cust-due-date').value = cust.dueDate;

            formLedgerState = cust.ledger && cust.ledger.length ? JSON.parse(JSON.stringify(cust.ledger)) : [];
            renderFormLedgerTable();
            recalculateLedgerFromForm();

            document.getElementById('form-heading').innerText = "Edit Statement of Account Record";
            document.getElementById('edit-badge').classList.remove('hidden');
            switchTab('add-customer');
        }

        function resetForm() {
            document.getElementById('customer-form').reset();
            document.getElementById('customer-id').value = '';
            document.getElementById('form-heading').innerText = "Statement of Account Entry Form";
            document.getElementById('edit-badge').classList.add('hidden');
            document.getElementById('cust-payment-method').value = '6months';
            document.getElementById('cust-branch').value = 'Main Branch';
            togglePaymentMethodFields();
            const today = new Date().toISOString().split('T')[0];
            document.getElementById('cust-date').value = today;
            document.getElementById('cust-due-date').value = today;
            initDefaultFormLedger();
        }

        function formatCurrency(amount) {
            return '₱' + (parseFloat(amount) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }

        function escapeHtml(str) {
            return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
        }

        function appendImportLog(message, tone) {
            const line = document.createElement('div');
            line.className = tone;
            line.textContent = message;
            logMessages.appendChild(line);
        }

        function showToast(message, type = 'info') {
            const container = document.getElementById('toast-container');
            const toast = document.createElement('div');
            const bgClass = type === 'success' ? 'bg-emerald-950/90 text-emerald-200 border-emerald-500 shadow-glow-emerald' : type === 'error' ? 'bg-rose-950/90 text-rose-200 border-rose-500' : 'bg-slate-900 text-slate-200 border-amber-500 shadow-glow-amber';
            toast.className = `p-3.5 px-4 rounded-2xl border shadow-2xl text-xs font-bold backdrop-blur-md flex items-center gap-2.5 transition-all duration-300 ${bgClass}`;
            toast.innerHTML = `<i class="fa-solid ${type === 'success' ? 'fa-circle-check text-emerald-400' : type === 'error' ? 'fa-circle-xmark text-rose-400' : 'fa-circle-info text-amber-400'} text-base"></i> <span>${escapeHtml(message)}</span>`;
            container.appendChild(toast);
            setTimeout(() => { toast.style.opacity = '0'; setTimeout(() => toast.remove(), 300); }, 3200);
        }

        let modalCallback = null;
        function showModal(title, message, onConfirm) {
            document.getElementById('modal-title').innerText = title;
            document.getElementById('modal-message').innerText = message;
            modalCallback = onConfirm;
            document.getElementById('custom-modal').classList.remove('hidden');
            document.getElementById('modal-confirm-btn').onclick = function() { if (modalCallback) modalCallback(); closeModal(); };
        }
        function closeModal() { document.getElementById('custom-modal').classList.add('hidden'); modalCallback = null; }

        async function installAdminApp() {
            if (!deferredAdminInstallPrompt) {
                showToast('Open your browser menu and choose Install app or Add to Home screen.', 'info');
                return;
            }
            deferredAdminInstallPrompt.prompt();
            await deferredAdminInstallPrompt.userChoice;
            deferredAdminInstallPrompt = null;
            document.getElementById('install-admin-app-button').classList.add('hidden');
        }

        window.addEventListener('beforeinstallprompt', event => {
            event.preventDefault();
            deferredAdminInstallPrompt = event;
            document.getElementById('install-admin-app-button').classList.remove('hidden');
        });
        window.addEventListener('appinstalled', () => {
            document.getElementById('install-admin-app-button').classList.add('hidden');
            showToast('Store ni Yuhan Admin is installed on this device.', 'success');
        });
        window.addEventListener('load', () => {
            if ('serviceWorker' in navigator && location.protocol !== 'file:') {
                navigator.serviceWorker.register('./service-worker.js').catch(error => {
                    console.error('Admin service worker registration failed:', error);
                    showToast('Admin app installation and offline shell could not be enabled.', 'error');
                });
            }
        });

let db = null;
        let SQL = null;
        let customers = [];
        let formLedgerState = [];
        let currentBranch = '';
        let currentBranchId = '';
        let currentUserBranchId = '';
        let branchNames = [];
        let branchRows = [];
        let currentUser = null;
        let isAdmin = false;
        let appInitialized = false;
        let deferredInstallPrompt = null;
        let cloudSession = null;
        let realtimeRefreshTimeout = null;
        const defaultBranchNames = ['Calinog', 'Dumalag', 'Tapaz'];

        const sampleSeedData = [];

        function setStaffAuthButtons(isAuthenticated) {
            document.getElementById('staff-login-button').classList.toggle('hidden', isAuthenticated);
            document.getElementById('staff-login-button').classList.toggle('flex', !isAuthenticated);
            document.getElementById('staff-logout-button').classList.toggle('hidden', !isAuthenticated);
            document.getElementById('staff-logout-button').classList.toggle('flex', isAuthenticated);
        }

        function setStaffAuthGate(isRequired) {
            const gate = document.getElementById('staff-auth-gate');
            gate.classList.toggle('hidden', !isRequired);
            document.querySelector('aside').inert = isRequired;
            document.querySelector('main').inert = isRequired;
            if (isRequired) gate.querySelector('button').focus();
        }

        async function loginStaff() {
            try {
                await window.SNYCloud.signOut();
            } catch (error) {
                console.error('Could not reset the Supabase session before login:', error);
                showToast(error.message || 'Could not start login. Please try again.', 'error');
                return;
            }
            sessionStorage.setItem('sny_staff_login_requested', 'true');
            window.location.reload();
        }

        async function logoutStaff() {
            const button = document.getElementById('staff-logout-button');
            button.disabled = true;
            try {
                await window.SNYCloud.signOut();
                sessionStorage.removeItem('sny_staff_login_requested');
                window.location.reload();
            } catch (error) {
                console.error('Could not sign out of Supabase:', error);
                showToast(error.message || 'Could not log out. Please try again.', 'error');
                button.disabled = false;
            }
        }

        function getBranchSlug(name) {
            return String(name || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'branch';
        }

        function getBranchDatabaseKey(name) {
            return `sny_${getBranchSlug(name)}_sqlite_binary`;
        }

        async function initializeBranches() {
            let localBranchNames = [];
            try {
                const storedBranches = JSON.parse(localStorage.getItem('sny_branches') || '[]');
                localBranchNames = Array.isArray(storedBranches) ? storedBranches : [];
            } catch (error) {
                console.error('Could not read the saved branch list:', error);
            }

            if (!Array.isArray(localBranchNames)) localBranchNames = [];
            localBranchNames = localBranchNames.filter(name => typeof name === 'string' && name.trim());
            if (localBranchNames.length === 0) {
                localBranchNames = [...defaultBranchNames];
            }

            localBranchNames.sort((left, right) => left.localeCompare(right));
            branchNames = localBranchNames;
            branchRows = branchNames.map((name, index) => ({ id: `local-${index}`, name }));
            const savedActiveBranch = localStorage.getItem('sny_active_branch');
            currentBranch = branchNames.find(name => name === savedActiveBranch) || branchNames[0];
            currentBranchId = '';
            localStorage.setItem('sny_branches', JSON.stringify(branchNames));
            localStorage.setItem('sny_active_branch', currentBranch);

            const selector = document.getElementById('branch-selector');
            branchNames.forEach(name => selector.add(new Option(name, name)));
            selector.value = currentBranch;
            document.getElementById('add-branch-button').classList.toggle('hidden', !isAdmin);
            document.getElementById('delete-branch-button').classList.toggle('hidden', !isAdmin);
            document.getElementById('delete-branch-button').disabled = branchNames.length <= 1 || !isAdmin;
            applyBranchIdentity();
        }

        function applyBranchIdentity() {
            const branchLabel = /\bbranch$/i.test(currentBranch) ? currentBranch : `${currentBranch} Branch`;
            document.title = `Store ni Yuhan ${branchLabel} - Statement of Account & Audit System`;
            document.getElementById('branch-label').textContent = branchLabel;
            document.getElementById('branch-ledger-label').textContent = `Store ni Yuhan - ${branchLabel} Official Ledger Entry`;
            document.getElementById('cust-address').placeholder = `e.g. Poblacion, ${currentBranch}`;
            document.getElementById('search-address-input').placeholder = `Filter locations in ${currentBranch}...`;
            document.querySelector('#sqlite-merge-input').parentElement.nextElementSibling.textContent =
                'Select exported database files from this or other branches to combine records.';
        }

        function switchBranch(name) {
            if (!branchNames.includes(name) || name === currentBranch) return;
            currentBranch = name;
            localStorage.setItem('sny_active_branch', currentBranch);
            window.location.reload();
        }

        async function addBranch() {
            const name = window.prompt('Enter the new branch name (for example: Roxas City):');
            if (name === null) return;
            const branchName = name.trim();
            if (!branchName) {
                showToast('Enter a branch name to continue.', 'error');
                return;
            }
            if (branchName.length > 60) {
                showToast('Branch names must be 60 characters or fewer.', 'error');
                return;
            }
            const slug = getBranchSlug(branchName);
            if (branchNames.some(existing => getBranchSlug(existing) === slug)) {
                showToast('A branch with that name already exists.', 'error');
                return;
            }

            branchNames.push(branchName);
            localStorage.setItem('sny_branches', JSON.stringify(branchNames));
            currentBranch = branchName;
            localStorage.setItem('sny_active_branch', currentBranch);
            window.location.reload();
        }

        function deleteCurrentBranch() {
            if (branchNames.length <= 1) {
                showToast('At least one branch must remain.', 'error');
                return;
            }

            const branchToDelete = currentBranch;
            const accountCount = customers.length;
            showModal(
                'Delete Branch',
                `Permanently delete "${branchToDelete}" and its ${accountCount} account(s) from this device? This cannot be undone.`,
                async () => {
                    const remainingBranches = branchNames.filter(name => name !== branchToDelete);
                    localStorage.setItem('sny_branches', JSON.stringify(remainingBranches));
                    localStorage.setItem('sny_active_branch', remainingBranches[0]);
                    localStorage.removeItem(getBranchDatabaseKey(branchToDelete));
                    window.location.reload();
                }
            );
        }

        window.onload = async function() {
            setStaffAuthButtons(false);
            const loginRequested = sessionStorage.getItem('sny_staff_login_requested') === 'true';
            sessionStorage.removeItem('sny_staff_login_requested');
            try {
                if (!loginRequested && !await window.SNYCloud.hasSession()) {
                    setStaffAuthGate(true);
                    return;
                }
                isAdmin = false;
                cloudSession = await window.SNYCloud.initialize('staff');
                setStaffAuthButtons(true);
                setStaffAuthGate(false);
                const assignedBranch = cloudSession.branches.find(branch => branch.id === cloudSession.profile.branch_id);
                currentBranch = assignedBranch.name;
                localStorage.setItem('sny_branches', JSON.stringify(cloudSession.branches.map(branch => branch.name)));
                localStorage.setItem('sny_active_branch', currentBranch);
                await initializeBranches();
                SQL = await initSqlJs({
                    locateFile: file => `https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.8.0/${file}`
                });

                const savedDbBinary = localStorage.getItem(getBranchDatabaseKey(currentBranch));
                if (savedDbBinary) {
                    try {
                        db = new SQL.Database(new Uint8Array(JSON.parse(savedDbBinary)));
                    } catch (error) {
                        console.error('Could not restore the local branch cache:', error);
                        db = new SQL.Database();
                    }
                } else {
                    db = new SQL.Database();
                }

                createTables();
                seedInitialDataIfEmpty();
                loadCustomersFromSQLite();
                document.getElementById('current-date-display').innerText =
                    new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                const today = new Date().toISOString().split('T')[0];
                document.getElementById('cust-date').value = today;
                document.getElementById('cust-due-date').value = today;
                togglePaymentMethodFields();
                initDefaultFormLedger();
                appInitialized = true;
                window.SNYCloud.subscribeToChanges(() => {
                    clearTimeout(realtimeRefreshTimeout);
                    realtimeRefreshTimeout = setTimeout(loadCustomersFromSQLite, 300);
                }, status => {
                    if (status === 'SUBSCRIBED') return;
                    console.error(`Supabase live-update channel status: ${status}`);
                    if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                        showToast('Live updates disconnected. Check the Supabase Realtime setup.', 'error');
                    }
                });
            } catch (error) {
                console.error('Could not start the local app:', error);
                showToast(error.message || 'Could not start the local database.', 'error');
                setStaffAuthButtons(false);
                setStaffAuthGate(true);
            }
        };

        function createTables() {
            if (!db) return;
            db.run(`
                CREATE TABLE IF NOT EXISTS customers (
                    id TEXT PRIMARY KEY,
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
            try { db.run("ALTER TABLE ledger_entries ADD COLUMN or_number TEXT;"); } catch (e) {}
            persistSQLiteLocally();
        }

        function seedInitialDataIfEmpty() {
            if (!db) return;
            const res = db.exec("SELECT COUNT(*) as count FROM customers");
            const count = res[0] && res[0].values[0] ? res[0].values[0][0] : 0;
            if (count === 0) {
                sampleSeedData.forEach(c => {
                    db.run(`
                        INSERT INTO customers 
                        (id, payment_method, name, date, address, phone, unit, model, cod, gross_amount, term, due_date)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    `, [c.id, c.paymentMethod, c.name, c.date, c.address, c.phone, c.unit, c.model, c.cod, c.grossAmount, c.term, c.dueDate]);

                    c.ledger.forEach(l => {
                        db.run(`
                            INSERT INTO ledger_entries (customer_id, payment_date, or_number, amount, credit, balance)
                            VALUES (?, ?, ?, ?, ?, ?)
                        `, [c.id, l.paymentDate, l.orNumber || '', l.amount, l.credit, l.balance]);
                    });
                });
                persistSQLiteLocally();
            }
        }

        function persistSQLiteLocally() {
            if (!db) return;
            try {
                const data = db.export();
                const array = Array.from(data);
                localStorage.setItem(getBranchDatabaseKey(currentBranch), JSON.stringify(array));
            } catch (err) {
                console.error("Failed to persist SQLite DB locally:", err);
            }
        }

        async function loadCustomersFromSQLite() {
            if (!cloudSession) return;
            try {
                const assignedBranch = cloudSession.branches.find(branch => branch.id === cloudSession.profile.branch_id);
                customers = await window.SNYCloud.getCustomers(cloudSession.profile.branch_id);
                customers.forEach(customer => {
                    customer.branch = assignedBranch ? assignedBranch.name : currentBranch;
                });
                refreshAllViews();
            } catch (error) {
                console.error('Could not load Supabase customers:', error);
                showToast(error.message || 'Could not load shared records.', 'error');
            }
        }

        function getLocalCustomerRecordsFromDb() {
            if (!db) return [];
            const records = [];
            const customerStatement = db.prepare("SELECT * FROM customers");
            try {
                while (customerStatement.step()) {
                    const row = customerStatement.getAsObject();
                    const ledgerStatement = db.prepare(`
                        SELECT payment_date AS paymentDate, or_number AS orNumber, amount, credit, balance
                        FROM ledger_entries
                        WHERE customer_id = ?
                        ORDER BY id
                    `);
                    ledgerStatement.bind([row.id]);
                    const ledger = [];
                    while (ledgerStatement.step()) ledger.push(ledgerStatement.getAsObject());
                    ledgerStatement.free();

                    records.push({
                        id: row.id,
                        paymentMethod: row.payment_method,
                        name: row.name,
                        date: row.date,
                        address: row.address,
                        phone: row.phone,
                        unit: row.unit,
                        model: row.model,
                        cod: row.cod,
                        grossAmount: row.gross_amount,
                        term: row.term,
                        dueDate: row.due_date,
                        ledger
                    });
                }
            } finally {
                customerStatement.free();
            }
            return records;
        }

        async function handleFormSubmit(event) {
            event.preventDefault();

            if (!appInitialized || !cloudSession) {
                showToast('Sign in with an assigned Staff account before saving records.', 'error');
                setStaffAuthGate(true);
                return;
            }

            if (!db) {
                if (SQL) {
                    db = new SQL.Database();
                    createTables();
                } else {
                    showToast('Database engine is not ready. Please refresh the page and try again.', 'error');
                    return;
                }
            }

            let id = document.getElementById('customer-id').value;
            if (!id) id = 'soa-' + Math.random().toString(36).substr(2, 8);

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
                await window.SNYCloud.saveCustomer(cloudSession.profile.branch_id, {
                    id, paymentMethod, name, date, address, phone, unit, model, cod, grossAmount, term, dueDate
                }, cleanLedger);
                await loadCustomersFromSQLite();
            } catch (error) {
                console.error('Could not save Supabase customer:', error);
                showToast(error.message || 'Could not save the shared record.', 'error');
                return;
            }
            resetForm();
            showToast(`SOA Statement saved for ${name}`, 'success');
            switchTab('customer-search');
        }

        function deleteCustomer(id) {
            const cust = customers.find(c => c.id === id);
            if (!cust) return;

            showModal('Delete Account Record', `Are you sure you want to permanently delete the local statement for ${cust.name}?`, async () => {
                try {
                    await window.SNYCloud.deleteCustomer(cloudSession.profile.branch_id, id);
                    await loadCustomersFromSQLite();
                    showToast('Record removed from the shared database.', 'info');
                } catch (error) {
                    console.error('Could not delete Supabase customer:', error);
                    showToast(error.message || 'Could not delete the shared record.', 'error');
                }
            });
        }

        function exportSQLiteDatabase() {
            if (!db) return;
            const binaryArray = db.export();
            const blob = new Blob([binaryArray], { type: 'application/x-sqlite3' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `store_ni_yuhan_${getBranchSlug(currentBranch)}_${new Date().toISOString().split('T')[0]}.db`;
            a.click();
            showToast('SQLite (.db) database file exported!', 'success');
        }

        async function mergeMultipleSQLiteDatabases(event) {
            const files = Array.from(event.target.files);
            if (!files || files.length === 0) return;

            if (!db) {
                db = new SQL.Database();
                createTables();
            }

            let importedCount = 0;
            let fileCount = files.length;
            const importedIds = new Set();

            for (const file of files) {
                try {
                    const arrayBuffer = await file.arrayBuffer();
                    const tempDb = new SQL.Database(new Uint8Array(arrayBuffer));

                    const custStmt = tempDb.prepare("SELECT * FROM customers");
                    while (custStmt.step()) {
                        const row = custStmt.getAsObject();

                        db.run(`
                            INSERT OR REPLACE INTO customers 
                            (id, payment_method, name, date, address, phone, unit, model, cod, gross_amount, term, due_date)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        `, [row.id, row.payment_method, row.name, row.date, row.address, row.phone, row.unit, row.model, row.cod, row.gross_amount, row.term, row.due_date]);
                        importedIds.add(row.id);

                        const ledgerStmt = tempDb.prepare("SELECT * FROM ledger_entries WHERE customer_id = ?");
                        ledgerStmt.bind([row.id]);
                        
                        db.run("DELETE FROM ledger_entries WHERE customer_id = ?", [row.id]);

                        while (ledgerStmt.step()) {
                            const lRow = ledgerStmt.getAsObject();
                            db.run(`
                                INSERT INTO ledger_entries (customer_id, payment_date, or_number, amount, credit, balance)
                                VALUES (?, ?, ?, ?, ?, ?)
                            `, [row.id, lRow.payment_date, lRow.or_number || '', lRow.amount, lRow.credit, lRow.balance]);
                        }
                        ledgerStmt.free();
                        importedCount++;
                    }
                    custStmt.free();
                    tempDb.close();
                } catch (err) {
                    console.error("Error reading file:", file.name, err);
                    showToast(`Error reading file: ${file.name}`, 'error');
                }
            }

            persistSQLiteLocally();
            loadCustomersFromSQLite();
            event.target.value = '';

            showToast(`Merged ${fileCount} file(s)! Total accounts combined: ${importedCount}`, 'success');
        }

        function calculateFinancialSummary() {
            let totalReceivables = 0;
            let totalCollectibles = 0;

            customers.forEach(cust => {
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

        function renderCustomerGrid(filteredList = null) {
            const grid = document.getElementById('customer-grid');
            const list = filteredList || customers;
            document.getElementById('search-count').innerText = list.length;

            if (list.length === 0) {
                grid.innerHTML = `<div class="col-span-full text-center py-16 glass-panel rounded-3xl border border-slate-800"><i class="fa-solid fa-folder-open text-4xl text-slate-600 mb-3 block"></i><p class="text-sm text-slate-400 font-medium">No matching SOA customer statements found in database.</p></div>`;
                return;
            }

            grid.innerHTML = list.map(c => {
                const isCash = c.paymentMethod === 'cash';
                const latestBalance = isCash ? 0 : ((c.ledger && c.ledger.length) ? c.ledger[c.ledger.length - 1].balance : (c.grossAmount - c.cod));
                const isPaid = latestBalance <= 0;

                let totalCreditPaid = 0;
                if (c.ledger && c.ledger.length) c.ledger.forEach(r => totalCreditPaid += (parseFloat(r.credit) || 0));
                const accountReceivable = isCash ? c.grossAmount : ((parseFloat(c.cod) || 0) + totalCreditPaid);

                return `
                <div class="glass-card p-6 rounded-3xl border ${isPaid ? 'border-emerald-500/40 shadow-glow-emerald bg-gradient-to-br from-emerald-950/20 via-slate-900/60 to-slate-900' : 'border-slate-800'} flex flex-col justify-between space-y-4 relative overflow-hidden group">
                    <div>
                        <div class="flex justify-between items-start mb-1.5 pr-1 gap-2">
                            <h4 class="font-bold text-slate-100 text-base group-hover:text-amber-300 transition-colors flex items-center gap-2 truncate">
                                <i class="fa-solid fa-user-circle text-amber-400 shrink-0"></i> <span class="truncate">${escapeHtml(c.name)}</span>
                            </h4>
                            ${isPaid ? `
                                <span class="shrink-0 px-2.5 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-black uppercase tracking-wider rounded-full flex items-center gap-1 shadow-sm">
                                    <i class="fa-solid fa-circle-check text-emerald-400"></i> PAID
                                </span>
                            ` : ''}
                        </div>
                        <div class="flex flex-wrap items-center gap-2 mb-3">
                            <span class="text-[10px] font-mono text-slate-400 bg-slate-950/80 px-2.5 py-0.5 rounded-md border border-slate-800">Date: ${escapeHtml(c.date)}</span>
                            <span class="text-[10px] font-bold px-2.5 py-0.5 rounded-md ${isCash ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20' : 'bg-indigo-500/10 text-indigo-300 border border-indigo-500/20'}">${escapeHtml(c.term)}</span>
                        </div>
                        <p class="text-xs text-slate-400 mb-1 flex items-center gap-2"><i class="fa-solid fa-phone text-slate-500"></i> ${escapeHtml(c.phone)}</p>
                        <p class="text-xs text-slate-400 mb-4 flex items-center gap-2"><i class="fa-solid fa-location-dot text-amber-500/80"></i> ${escapeHtml(c.address)}</p>
                        
                        <div class="bg-slate-950/80 p-3.5 rounded-2xl border ${isPaid ? 'border-emerald-500/20' : 'border-slate-800/80'} space-y-2.5 text-xs shadow-inner">
                            <div class="flex justify-between items-center"><span class="text-slate-400">Unit / Model:</span><span class="font-semibold text-slate-200">${escapeHtml(c.unit)} (${escapeHtml(c.model)})</span></div>
                            <div class="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/80">
                                <div><span class="text-[10px] text-slate-400 block font-medium">Gross Amount</span><span class="font-bold text-indigo-300 font-mono">${formatCurrency(c.grossAmount)}</span></div>
                                <div><span class="text-[10px] text-slate-400 block font-medium">COD / Down</span><span class="font-bold text-amber-400 font-mono">${isCash ? 'ג‚±0.00' : formatCurrency(c.cod)}</span></div>
                                <div class="col-span-2 flex justify-between pt-1.5 border-t border-slate-800/80"><span class="text-[10px] text-emerald-400 font-medium">Receivable Paid:</span><span class="font-bold text-emerald-400 font-mono">${formatCurrency(accountReceivable)}</span></div>
                                <div class="col-span-2 flex justify-between pt-1 border-t border-slate-800/80 items-center">
                                    <span class="text-[10px] text-amber-400 font-medium">Collectible (Balance):</span>
                                    <span class="font-black ${isPaid ? 'text-emerald-400 font-extrabold bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/30' : 'text-amber-400'} font-mono">
                                        ${isPaid ? 'ג‚±0.00 (PAID IN FULL)' : formatCurrency(latestBalance)}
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

        function filterCustomers() {
            const query = document.getElementById('search-name-input').value.toLowerCase().trim();
            if (!query) return renderCustomerGrid();
            const filtered = customers.filter(c => c.name.toLowerCase().includes(query) || c.unit.toLowerCase().includes(query) || c.address.toLowerCase().includes(query) || c.model.toLowerCase().includes(query));
            renderCustomerGrid(filtered);
        }

        function renderAddressDirectory() {
            const container = document.getElementById('address-groups-container');
            const groups = {};
            customers.forEach(c => {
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
                            return `
                            <div class="py-3 flex justify-between items-center text-xs hover:bg-slate-900/30 px-2 rounded-xl transition">
                                <div class="flex items-center gap-2">
                                    <span class="font-bold text-slate-200">${escapeHtml(c.name)}</span>
                                    ${isCustPaid ? `<span class="px-2 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[9px] font-bold rounded-md uppercase tracking-wider"><i class="fa-solid fa-check"></i> PAID</span>` : ''}
                                    <span class="text-slate-400 font-mono text-[11px]">(${escapeHtml(c.phone)})</span>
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
            const cards = document.getElementById('address-groups-container').children;
            for (let card of cards) card.style.display = card.innerText.toLowerCase().includes(query) ? 'block' : 'none';
        }

        function populateAuditAccountDropdown() {
            const select = document.getElementById('audit-account-select');
            if (customers.length === 0) select.innerHTML = `<option value="">No Statement Accounts Available</option>`;
            else select.innerHTML = customers.map(c => {
                const isCash = c.paymentMethod === 'cash';
                const latestBal = isCash ? 0 : ((c.ledger && c.ledger.length) ? c.ledger[c.ledger.length - 1].balance : (c.grossAmount - c.cod));
                const paidTag = latestBal <= 0 ? ' [PAID]' : '';
                return `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}${paidTag} - ${escapeHtml(c.unit)} [${isCash ? 'Cash' : '6 Mo.'}]</option>`;
            }).join('');
        }

        function openPrintTabForAccount(id) {
            switchTab('monthly-audit');
            document.getElementById('audit-account-select').value = id;
            loadSelectedAccountForPrint();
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
            togglePaymentMethodFields();
            const today = new Date().toISOString().split('T')[0];
            document.getElementById('cust-date').value = today;
            document.getElementById('cust-due-date').value = today;
            initDefaultFormLedger();
        }

        function formatCurrency(amount) {
            return '\u20B1' + (parseFloat(amount) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }

        function escapeHtml(str) {
            return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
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

        async function installApp() {
            if (!deferredInstallPrompt) {
                showToast('Open your browser menu and choose Install app or Add to Home screen.', 'info');
                return;
            }
            deferredInstallPrompt.prompt();
            await deferredInstallPrompt.userChoice;
            deferredInstallPrompt = null;
            document.getElementById('install-app-button').classList.add('hidden');
        }

        window.addEventListener('beforeinstallprompt', event => {
            event.preventDefault();
            deferredInstallPrompt = event;
            document.getElementById('install-app-button').classList.remove('hidden');
        });
        window.addEventListener('appinstalled', () => {
            document.getElementById('install-app-button').classList.add('hidden');
            showToast('Store ni Yuhan Staff is installed on this device.', 'success');
        });
        window.addEventListener('load', () => {
            if ('serviceWorker' in navigator && location.protocol !== 'file:') {
                navigator.serviceWorker.register('./service-worker.js').catch(error => {
                    console.error('Service worker registration failed:', error);
                    showToast('App installation and offline support could not be enabled.', 'error');
                });
            }
        });
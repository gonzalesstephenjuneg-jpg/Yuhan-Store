(() => {
    const url = window.SNY_SUPABASE_URL;
    const anonKey = window.SNY_SUPABASE_ANON_KEY;

    if (!url || !anonKey || !window.supabase) {
        window.SNYCloud = {
            ready: false,
            error: 'Supabase browser configuration is incomplete.'
        };
        return;
    }

    const appRole = /\/Staff\//i.test(window.location.pathname) ? 'staff' : 'admin';
    const client = window.supabase.createClient(url, anonKey, {
        auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: false,
            storageKey: `sny-${appRole}-auth`
        }
    });

    async function hasSession() {
        const sessionResult = await client.auth.getSession();
        if (sessionResult.error) throw sessionResult.error;
        return Boolean(sessionResult.data.session);
    }

    async function signIn(email, password) {
        const result = await client.auth.signInWithPassword({
            email: email.trim(),
            password
        });
        if (result.error) throw result.error;
        return result.data.session;
    }

    async function fetchAllPages(createQuery) {
        const pageSize = 500;
        const rows = [];

        for (let offset = 0; ; offset += pageSize) {
            const { data, error } = await createQuery().range(offset, offset + pageSize - 1);
            if (error) throw error;

            const page = data || [];
            rows.push(...page);
            if (page.length < pageSize) return rows;
        }
    }

    async function getProfile() {
        const { data, error } = await client
            .from('sny_profiles')
            .select('role, branch_id')
            .single();
        if (error) throw error;
        return data;
    }

    async function getBranches() {
        const { data, error } = await client
            .from('sny_branches')
            .select('id, name')
            .order('name');
        if (error) throw error;
        return data || [];
    }

    async function getCustomers(branchId) {
        const customerRows = await fetchAllPages(() => {
            let query = client
                .from('sny_customers')
                .select('id, branch_id, payment_method, name, date, address, phone, unit, model, cod, gross_amount, term, due_date');
            if (branchId) query = query.eq('branch_id', branchId);
            return query.order('name').order('id');
        });

        const ids = (customerRows || []).map(row => row.id);
        let ledgerRows = [];
        for (let offset = 0; offset < ids.length; offset += 500) {
            const customerIds = ids.slice(offset, offset + 500);
            const pageRows = await fetchAllPages(() => {
                let query = client
                    .from('sny_ledger_entries')
                    .select('customer_id, payment_date, or_number, amount, credit, balance');
                if (branchId) query = query.eq('branch_id', branchId);
                return query.in('customer_id', customerIds).order('id');
            });
            ledgerRows.push(...pageRows);
        }

        const ledgersByCustomer = Object.create(null);
        ledgerRows.forEach(row => {
            if (!ledgersByCustomer[row.customer_id]) ledgersByCustomer[row.customer_id] = [];
            ledgersByCustomer[row.customer_id].push({
                paymentDate: row.payment_date,
                orNumber: row.or_number || '',
                amount: row.amount,
                credit: row.credit,
                balance: Number(row.balance) || 0
            });
        });

        return (customerRows || []).map(row => ({
            id: row.id,
            branchId: row.branch_id,
            branch: '',
            paymentMethod: row.payment_method,
            name: row.name,
            date: row.date,
            address: row.address,
            phone: row.phone,
            unit: row.unit,
            model: row.model,
            cod: Number(row.cod) || 0,
            grossAmount: Number(row.gross_amount) || 0,
            term: row.term,
            dueDate: row.due_date,
            ledger: ledgersByCustomer[row.id] || []
        }));
    }

    async function saveCustomer(branchId, customer, ledger) {
        const { error } = await client.rpc('sny_save_customer_with_ledger', {
            p_branch_id: branchId,
            p_customer: {
                id: customer.id,
                payment_method: customer.paymentMethod,
                name: customer.name,
                date: customer.date,
                address: customer.address,
                phone: customer.phone,
                unit: customer.unit,
                model: customer.model,
                cod: customer.cod,
                gross_amount: customer.grossAmount,
                term: customer.term,
                due_date: customer.dueDate
            },
            p_ledger: ledger
        });
        if (error) throw error;
    }

    async function importSQLiteBranch(branchId, customers, ledger, commit) {
        const { data, error } = await client.rpc('sny_import_sqlite_branch', {
            p_branch_id: branchId,
            p_customers: customers,
            p_ledger: ledger,
            p_commit: commit
        });
        if (error && error.code === 'PGRST202') {
            throw new Error('The SQLite import RPC is not installed. Run Staff/supabase-import-migration.sql in the Supabase SQL Editor.');
        }
        if (error) throw error;
        return data;
    }

    async function deleteCustomer(branchId, customerId) {
        let query = client
            .from('sny_customers')
            .delete()
            .eq('id', customerId);
        if (branchId) query = query.eq('branch_id', branchId);
        const { error } = await query;
        if (error) throw error;
    }

    function subscribeToChanges(onChange, onStatus, onBranchesChange) {
        return client
            .channel('sny-admin-live-updates')
            .on('postgres_changes', {
                event: '*',
                schema: 'public',
                table: 'sny_customers'
            }, onChange)
            .on('postgres_changes', {
                event: '*',
                schema: 'public',
                table: 'sny_ledger_entries'
            }, onChange)
            .on('postgres_changes', {
                event: '*',
                schema: 'public',
                table: 'sny_branches'
            }, onBranchesChange || onChange)
            .subscribe(onStatus);
    }

    async function initialize(requiredRole) {
        const sessionResult = await client.auth.getSession();
        if (sessionResult.error) throw sessionResult.error;
        if (!sessionResult.data.session) throw new Error('Sign in is required.');

        const profile = await getProfile();
        if (requiredRole === 'admin' && profile.role !== 'admin') {
            throw new Error('This account does not have Admin access.');
        }
        if (requiredRole === 'staff' && profile.role !== 'staff') {
            throw new Error('This account does not have Staff access.');
        }
        if (requiredRole === 'staff' && !profile.branch_id) {
            throw new Error('This Staff account has no branch assigned. Assign a branch in sny_profiles.');
        }
        const branches = await getBranches();
        return { profile, branches, client };
    }

    async function signOut() {
        const sessionResult = await client.auth.getSession();
        if (sessionResult.error) throw sessionResult.error;
        if (!sessionResult.data.session) return;

        const { error } = await client.auth.signOut({ scope: 'local' });
        if (error) throw error;
    }

    window.SNYCloud = {
        ready: true,
        client,
        hasSession,
        signIn,
        initialize,
        signOut,
        getBranches,
        getCustomers,
        saveCustomer,
        importSQLiteBranch,
        deleteCustomer,
        subscribeToChanges
    };
})();

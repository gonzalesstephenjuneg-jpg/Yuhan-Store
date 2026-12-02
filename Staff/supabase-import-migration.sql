create or replace function public.sny_import_sqlite_branch(
    p_branch_id uuid,
    p_customers jsonb,
    p_ledger jsonb,
    p_commit boolean
)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
    customer_count integer;
    ledger_count integer;
    conflict_ids text[];
begin
    if not public.sny_is_admin() then
        raise exception 'Only an admin can import a SQLite branch database.';
    end if;

    if p_commit is null then
        raise exception 'The import mode must be specified.';
    end if;
    if p_customers is null or jsonb_typeof(p_customers) is distinct from 'array'
       or p_ledger is null or jsonb_typeof(p_ledger) is distinct from 'array' then
        raise exception 'Customers and ledger entries must be JSON arrays.';
    end if;
    if not exists (select 1 from public.sny_branches where id = p_branch_id) then
        raise exception 'The selected target branch does not exist.';
    end if;

    customer_count := jsonb_array_length(p_customers);
    ledger_count := jsonb_array_length(p_ledger);
    if customer_count < 1 or customer_count > 10000 or ledger_count > 50000 then
        raise exception 'Import size is outside the allowed limits.';
    end if;

    if exists (
        select 1
        from jsonb_to_recordset(p_customers) as source(id text)
        where nullif(btrim(source.id), '') is null
    ) then
        raise exception 'Every imported customer must have a non-empty ID.';
    end if;
    if exists (
        select source.id
        from jsonb_to_recordset(p_customers) as source(id text)
        group by source.id
        having count(*) > 1
    ) then
        raise exception 'The import contains duplicate customer IDs.';
    end if;
    if exists (
        select 1
        from jsonb_to_recordset(p_customers) as source(
            id text,
            payment_method text,
            name text
        )
        where nullif(btrim(source.payment_method), '') is null
           or nullif(btrim(source.name), '') is null
    ) then
        raise exception 'Every imported customer must have a name and payment method.';
    end if;
    if exists (
        select 1
        from jsonb_to_recordset(p_ledger) as entry(customer_id text)
        where not exists (
            select 1
            from jsonb_to_recordset(p_customers) as source(id text)
            where source.id = entry.customer_id
        )
    ) then
        raise exception 'A ledger entry refers to a customer outside this import.';
    end if;

    select coalesce(array_agg(existing.id order by existing.id), array[]::text[])
    into conflict_ids
    from (
        select distinct source.id
        from jsonb_to_recordset(p_customers) as source(id text)
        join public.sny_customers as current_customer on current_customer.id = source.id
    ) as existing;

    if cardinality(conflict_ids) > 0 then
        return jsonb_build_object(
            'ready', false,
            'imported', false,
            'customer_count', customer_count,
            'ledger_count', ledger_count,
            'conflict_ids', to_jsonb(conflict_ids)
        );
    end if;

    if not p_commit then
        return jsonb_build_object(
            'ready', true,
            'imported', false,
            'customer_count', customer_count,
            'ledger_count', ledger_count,
            'conflict_ids', '[]'::jsonb
        );
    end if;

    insert into public.sny_customers (
        id, branch_id, payment_method, name, date, address, phone, unit,
        model, cod, gross_amount, term, due_date
    )
    select
        source.id, p_branch_id, source.payment_method, source.name, source.date,
        source.address, source.phone, source.unit, source.model,
        coalesce(source.cod, 0), coalesce(source.gross_amount, 0),
        source.term, source.due_date
    from jsonb_to_recordset(p_customers) as source(
        id text,
        payment_method text,
        name text,
        date text,
        address text,
        phone text,
        unit text,
        model text,
        cod numeric,
        gross_amount numeric,
        term text,
        due_date text
    );

    insert into public.sny_ledger_entries (
        branch_id, customer_id, payment_date, or_number, amount, credit, balance
    )
    select
        p_branch_id, entry.customer_id, entry.payment_date,
        coalesce(entry.or_number, ''), entry.amount, entry.credit,
        coalesce(entry.balance, 0)
    from jsonb_to_recordset(p_ledger) as entry(
        customer_id text,
        payment_date text,
        or_number text,
        amount text,
        credit text,
        balance numeric
    );

    return jsonb_build_object(
        'ready', true,
        'imported', true,
        'customer_count', customer_count,
        'ledger_count', ledger_count,
        'conflict_ids', '[]'::jsonb
    );
end;
$$;

revoke all on function public.sny_import_sqlite_branch(uuid, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.sny_import_sqlite_branch(uuid, jsonb, jsonb, boolean) to authenticated;

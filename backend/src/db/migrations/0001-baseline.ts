import { MigrationInterface, QueryRunner } from 'typeorm';

/** The schema as it stood before migrations were introduced. */
export class Baseline1797960000001 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    // Databases created from schema.sql already have these tables.
    if (!(await queryRunner.hasTable('users'))) {
      await queryRunner.query(ORIGINAL_SCHEMA);
    }
    // Safe to repeat, so a database missing any of these catches up here.
    await queryRunner.query(LATER_ADDITIONS);
  }

  down(): Promise<void> {
    return Promise.reject(new Error('The baseline cannot be reverted'));
  }
}

const ORIGINAL_SCHEMA = `
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(50) NOT NULL, -- Student, Admin, Cashier, ServingStaff, KitchenStaff
    full_name BYTEA NOT NULL, -- Encrypted using pgp_sym_encrypt
    phone_number BYTEA, -- Encrypted using pgp_sym_encrypt
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE students (
    id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    student_number VARCHAR(50) UNIQUE NOT NULL
);

CREATE TABLE administrators (
    id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    department VARCHAR(100)
);

CREATE TABLE cashiers (
    id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    station_number VARCHAR(50)
);

CREATE TABLE wallets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    balance DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE menus (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    publish_date DATE UNIQUE NOT NULL,
    is_active BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE dishes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    menu_id UUID REFERENCES menus(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    price DECIMAL(10, 2) NOT NULL,
    dietary_tags TEXT[], -- e.g. 'vegan', 'gluten-free'
    prepared_quantity INTEGER NOT NULL DEFAULT 0,
    is_sold_out BOOLEAN DEFAULT FALSE,
    image_url VARCHAR(500), -- Path to uploaded meal image
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE orders (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id), -- nullable for walk-ins
    total_amount DECIMAL(10, 2) NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'PENDING', -- PENDING, CONFIRMED, PARTIALLY_COLLECTED, COLLECTED, REFUNDED
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_orders_uncollected ON orders(status) WHERE status NOT IN ('COLLECTED', 'REFUNDED');

CREATE TABLE order_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID REFERENCES orders(id) ON DELETE CASCADE,
    dish_id UUID REFERENCES dishes(id),
    quantity INTEGER NOT NULL DEFAULT 1,
    unit_price DECIMAL(10, 2) NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'PENDING', -- PENDING, COLLECTED, REFUNDED
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_order_items_composite ON order_items(order_id, dish_id);

CREATE TABLE payments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID REFERENCES orders(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL, -- added for wallet topups
    amount DECIMAL(10, 2) NOT NULL,
    method VARCHAR(50) NOT NULL, -- MPESA, CARD, WALLET
    status VARCHAR(50) NOT NULL DEFAULT 'PENDING', -- PENDING, COMPLETED, FAILED, REFUNDED
    transaction_reference VARCHAR(100), -- Daraja receipt number etc.
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE reference_numbers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID REFERENCES orders(id) ON DELETE CASCADE UNIQUE,
    reference_code VARCHAR(6) UNIQUE NOT NULL, -- 6-char alphanumeric
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE loyalty_accounts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    student_id UUID REFERENCES students(id) ON DELETE CASCADE UNIQUE,
    points_balance INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE kitchen_tickets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID REFERENCES orders(id) ON DELETE CASCADE,
    status VARCHAR(50) NOT NULL DEFAULT 'QUEUED', -- QUEUED, PREPARING, READY
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Trigger for loyalty points
CREATE OR REPLACE FUNCTION credit_loyalty_points()
RETURNS TRIGGER AS $$
DECLARE
    order_student_id UUID;
    points_to_add INTEGER;
BEGIN
    -- Check if status changed to 'COLLECTED'
    IF NEW.status = 'COLLECTED' AND OLD.status != 'COLLECTED' THEN
        -- Get the student id (only if order belongs to a student)
        SELECT s.id INTO order_student_id
        FROM orders o
        JOIN students s ON o.user_id = s.id
        WHERE o.id = NEW.id;

        IF order_student_id IS NOT NULL THEN
            -- Calculate points (1 pt per KES 10)
            points_to_add := FLOOR(NEW.total_amount / 10);
            
            -- Add points or create loyalty account
            INSERT INTO loyalty_accounts (student_id, points_balance)
            VALUES (order_student_id, points_to_add)
            ON CONFLICT (student_id) DO UPDATE
            SET points_balance = loyalty_accounts.points_balance + points_to_add,
                updated_at = CURRENT_TIMESTAMP;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER order_collected_loyalty_trigger
AFTER UPDATE ON orders
FOR EACH ROW
EXECUTE FUNCTION credit_loyalty_points();
`;

const LATER_ADDITIONS = `
-- Create loyalty_transactions table to log earn, redeem, and refund actions
CREATE TABLE IF NOT EXISTS loyalty_transactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    loyalty_account_id UUID REFERENCES loyalty_accounts(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL, -- Positive for earns/refund-returns, negative for redemptions/refund-deductions
    transaction_type VARCHAR(50) NOT NULL, -- 'EARN', 'REDEEM', 'REFUND_DEDUCT', 'REFUND_RETURN'
    reference_id VARCHAR(100), -- Order UUID or Payment UUID
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_loyalty_transactions_account ON loyalty_transactions(loyalty_account_id);

-- Add status field to loyalty_accounts
ALTER TABLE loyalty_accounts ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'ACTIVE'; -- 'ACTIVE', 'FROZEN'

-- Add low-stock and sold-out tracking timestamps to dishes
ALTER TABLE dishes ADD COLUMN IF NOT EXISTS low_stock_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE dishes ADD COLUMN IF NOT EXISTS sold_out_at TIMESTAMP WITH TIME ZONE;

-- Create audit_logs table to track changes in payments and encrypted personal data (users table)
CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    table_name VARCHAR(100) NOT NULL,
    action VARCHAR(50) NOT NULL, -- 'INSERT', 'UPDATE', 'DELETE'
    record_id VARCHAR(100) NOT NULL,
    old_values JSONB,
    new_values JSONB,
    changed_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Trigger function to automatically log changes
CREATE OR REPLACE FUNCTION audit_log_trigger_func()
RETURNS TRIGGER AS $$
DECLARE
    old_data JSONB := NULL;
    new_data JSONB := NULL;
    rec_id VARCHAR(100);
BEGIN
    IF TG_OP = 'UPDATE' THEN
        old_data := to_jsonb(OLD);
        new_data := to_jsonb(NEW);
        rec_id := CAST(OLD.id AS VARCHAR);
    ELSIF TG_OP = 'INSERT' THEN
        new_data := to_jsonb(NEW);
        rec_id := CAST(NEW.id AS VARCHAR);
    ELSIF TG_OP = 'DELETE' THEN
        old_data := to_jsonb(OLD);
        rec_id := CAST(OLD.id AS VARCHAR);
    END IF;

    -- Strip sensitive encrypted binary fields from logs to keep them secure
    IF old_data ? 'full_name' THEN old_data := old_data - 'full_name' - 'password_hash'; END IF;
    IF new_data ? 'full_name' THEN new_data := new_data - 'full_name' - 'password_hash'; END IF;
    IF old_data ? 'phone_number' THEN old_data := old_data - 'phone_number'; END IF;
    IF new_data ? 'phone_number' THEN new_data := new_data - 'phone_number'; END IF;

    INSERT INTO audit_logs (table_name, action, record_id, old_values, new_values, changed_at)
    VALUES (TG_TABLE_NAME, TG_OP, rec_id, old_data, new_data, CURRENT_TIMESTAMP);

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Bind triggers to users (personal data) and payments tables
DROP TRIGGER IF EXISTS audit_users_trigger ON users;
CREATE TRIGGER audit_users_trigger
AFTER INSERT OR UPDATE OR DELETE ON users
FOR EACH ROW EXECUTE FUNCTION audit_log_trigger_func();

DROP TRIGGER IF EXISTS audit_payments_trigger ON payments;
CREATE TRIGGER audit_payments_trigger
AFTER INSERT OR UPDATE OR DELETE ON payments
FOR EACH ROW EXECUTE FUNCTION audit_log_trigger_func();

-- Add points_redeemed column to orders
ALTER TABLE orders ADD COLUMN IF NOT EXISTS points_redeemed INTEGER DEFAULT 0;

-- Add category column to dishes
ALTER TABLE dishes ADD COLUMN IF NOT EXISTS category VARCHAR(50) DEFAULT 'Meals';

-- Add failure_reason column to payments
ALTER TABLE payments ADD COLUMN IF NOT EXISTS failure_reason VARCHAR(255);

-- Create academic_events table
CREATE TABLE IF NOT EXISTS academic_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    event_type VARCHAR(50) NOT NULL, -- EXAM_WEEK, SEMESTER_BREAK
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
`;

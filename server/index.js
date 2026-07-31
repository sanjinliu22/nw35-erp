/* ================================================================
   北纬35° 产品购销管理系统 - 后端服务
   Express + SQLite REST API
   ================================================================ */

const express = require('express');
const cors = require('cors');
const path = require('path');
const Database = require('better-sqlite3');
const { v4: uuidv4 } = require('uuid');

const app = express();
const PORT = process.env.PORT || 3456;

// 中间件
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// 静态文件服务（前端）
app.use(express.static(path.join(__dirname, '..')));

// ================================================================
// 数据库初始化
// ================================================================
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'erp.db');
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function initDB() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY, code TEXT UNIQUE, name TEXT, category TEXT,
      unit TEXT, purchase_price REAL DEFAULT 0, sale_price REAL DEFAULT 0,
      stock REAL DEFAULT 0, min_stock REAL DEFAULT 0,
      created_at TEXT, updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY, code TEXT UNIQUE, name TEXT, contact TEXT,
      phone TEXT, address TEXT, created_at TEXT, updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY, code TEXT UNIQUE, name TEXT, contact TEXT,
      phone TEXT, address TEXT, created_at TEXT, updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS purchase_orders (
      id TEXT PRIMARY KEY, order_no TEXT UNIQUE, supplier_id TEXT,
      items TEXT, total_amount REAL DEFAULT 0, status TEXT DEFAULT 'draft',
      note TEXT, created_by TEXT, created_at TEXT, updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sales_orders (
      id TEXT PRIMARY KEY, order_no TEXT UNIQUE, customer_id TEXT,
      items TEXT, total_amount REAL DEFAULT 0, status TEXT DEFAULT 'draft',
      note TEXT, created_by TEXT, created_at TEXT, updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS inventory_logs (
      id TEXT PRIMARY KEY, product_id TEXT, type TEXT, quantity REAL,
      related_order TEXT, operator TEXT, created_at TEXT
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, name TEXT, role TEXT, permissions TEXT
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY, value TEXT
    );
  `);

  // 种子数据
  const userCount = db.prepare('SELECT COUNT(*) as cnt FROM users').get();
  if (userCount.cnt === 0) {
    seedData();
  }
}

function seedData() {
  const now = new Date().toISOString();

  const insertUser = db.prepare('INSERT INTO users (id, name, role, permissions) VALUES (?, ?, ?, ?)');
  insertUser.run('admin', '管理员', '系统管理员', '["all"]');
  insertUser.run('purchaser', '采购经理', '采购经理', '["view","purchase","products"]');
  insertUser.run('seller', '销售经理', '销售经理', '["view","sales","customers"]');
  insertUser.run('storekeeper', '仓管员', '仓管员', '["view","inventory"]');
  insertUser.run('guest', '访客', '只读用户', '["view"]');

  const insertProduct = db.prepare('INSERT INTO products (id,code,name,category,unit,purchase_price,sale_price,stock,min_stock,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  insertProduct.run('p1','HW-001','岩烧即食紫菜','岩烧系列','袋',6.50,12.80,200,30,now,now);
  insertProduct.run('p2','HW-002','三层海苔夹心卷（鳕鱼味）','夹心卷系列','盒',8.00,15.80,150,20,now,now);
  insertProduct.run('p3','HW-003','三层海苔夹心卷（肉松味）','夹心卷系列','盒',8.20,15.80,150,20,now,now);
  insertProduct.run('p4','HW-004','拌饭海苔碎','拌饭系列','袋',4.50,9.90,300,40,now,now);
}

initDB();

// ================================================================
// API 路由
// ================================================================

// --- 用户 ---
app.get('/api/users', (req, res) => {
  const users = db.prepare('SELECT * FROM users').all();
  res.json(users.map(u => ({ ...u, permissions: JSON.parse(u.permissions) })));
});

app.post('/api/users', (req, res) => {
  const { name, role, permissions } = req.body;
  const id = uuidv4();
  db.prepare('INSERT INTO users (id,name,role,permissions) VALUES (?,?,?,?)').run(id, name, role, JSON.stringify(permissions || ['view']));
  res.json({ id, name, role, permissions: permissions || ['view'] });
});

app.delete('/api/users/:id', (req, res) => {
  if (req.params.id === 'admin') return res.status(400).json({ error: '不能删除管理员' });
  db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// --- 商品 ---
app.get('/api/products', (req, res) => {
  res.json(db.prepare('SELECT * FROM products ORDER BY created_at DESC').all());
});

app.post('/api/products', (req, res) => {
  const { code, name, category, unit, purchasePrice, salePrice, stock, minStock } = req.body;
  const id = req.body.id || uuidv4();
  const now = new Date().toISOString();
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (existing) {
    db.prepare('UPDATE products SET code=?,name=?,category=?,unit=?,purchase_price=?,sale_price=?,stock=?,min_stock=?,updated_at=? WHERE id=?')
      .run(code,name,category,unit,purchasePrice||0,salePrice||0,stock||0,minStock||0,now,id);
  } else {
    db.prepare('INSERT INTO products (id,code,name,category,unit,purchase_price,sale_price,stock,min_stock,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(id,code,name,category,unit,purchasePrice||0,salePrice||0,stock||0,minStock||0,now,now);
  }
  broadcast('product_updated');
  res.json(db.prepare('SELECT * FROM products WHERE id = ?').get(id));
});

app.delete('/api/products/:id', (req, res) => {
  db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
  broadcast('product_updated');
  res.json({ success: true });
});

// --- 供应商 ---
app.get('/api/suppliers', (req, res) => {
  res.json(db.prepare('SELECT * FROM suppliers ORDER BY created_at DESC').all());
});

app.post('/api/suppliers', (req, res) => {
  const { code, name, contact, phone, address } = req.body;
  const id = req.body.id || uuidv4();
  const now = new Date().toISOString();
  const existing = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id);
  if (existing) {
    db.prepare('UPDATE suppliers SET code=?,name=?,contact=?,phone=?,address=?,updated_at=? WHERE id=?')
      .run(code,name,contact||'',phone||'',address||'',now,id);
  } else {
    db.prepare('INSERT INTO suppliers (id,code,name,contact,phone,address,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(id,code,name,contact||'',phone||'',address||'',now,now);
  }
  broadcast('supplier_updated');
  res.json(db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id));
});

app.delete('/api/suppliers/:id', (req, res) => {
  db.prepare('DELETE FROM suppliers WHERE id = ?').run(req.params.id);
  broadcast('supplier_updated');
  res.json({ success: true });
});

// --- 客户 ---
app.get('/api/customers', (req, res) => {
  res.json(db.prepare('SELECT * FROM customers ORDER BY created_at DESC').all());
});

app.post('/api/customers', (req, res) => {
  const { code, name, contact, phone, address } = req.body;
  const id = req.body.id || uuidv4();
  const now = new Date().toISOString();
  const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  if (existing) {
    db.prepare('UPDATE customers SET code=?,name=?,contact=?,phone=?,address=?,updated_at=? WHERE id=?')
      .run(code,name,contact||'',phone||'',address||'',now,id);
  } else {
    db.prepare('INSERT INTO customers (id,code,name,contact,phone,address,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(id,code,name,contact||'',phone||'',address||'',now,now);
  }
  broadcast('customer_updated');
  res.json(db.prepare('SELECT * FROM customers WHERE id = ?').get(id));
});

app.delete('/api/customers/:id', (req, res) => {
  db.prepare('DELETE FROM customers WHERE id = ?').run(req.params.id);
  broadcast('customer_updated');
  res.json({ success: true });
});

// --- 采购订单 ---
app.get('/api/purchase-orders', (req, res) => {
  const orders = db.prepare('SELECT * FROM purchase_orders ORDER BY created_at DESC').all();
  res.json(orders.map(o => ({ ...o, items: JSON.parse(o.items || '[]') })));
});

app.post('/api/purchase-orders', (req, res) => {
  const { orderNo, supplierId, items, totalAmount, status, note, createdBy } = req.body;
  const id = req.body.id || uuidv4();
  const now = new Date().toISOString();
  const existing = db.prepare('SELECT * FROM purchase_orders WHERE id = ?').get(id);
  if (existing) {
    db.prepare('UPDATE purchase_orders SET order_no=?,supplier_id=?,items=?,total_amount=?,status=?,note=?,updated_at=? WHERE id=?')
      .run(orderNo,supplierId,JSON.stringify(items),totalAmount||0,status||'draft',note||'',now,id);
  } else {
    db.prepare('INSERT INTO purchase_orders (id,order_no,supplier_id,items,total_amount,status,note,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(id,orderNo,supplierId,JSON.stringify(items),totalAmount||0,status||'draft',note||'',createdBy||'',now,now);
  }
  broadcast('order_updated');
  res.json({ id, orderNo, status: status || 'draft' });
});

app.delete('/api/purchase-orders/:id', (req, res) => {
  db.prepare('DELETE FROM purchase_orders WHERE id = ?').run(req.params.id);
  broadcast('order_updated');
  res.json({ success: true });
});

// 采购入库
app.post('/api/purchase-orders/:id/receive', (req, res) => {
  const order = db.prepare('SELECT * FROM purchase_orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: '订单不存在' });
  if (order.status !== 'confirmed') return res.status(400).json({ error: '只有已确认的订单才能入库' });

  const now = new Date().toISOString();
  const items = JSON.parse(order.items || '[]');

  const updateStock = db.prepare('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?');
  const insertLog = db.prepare('INSERT INTO inventory_logs (id,product_id,type,quantity,related_order,operator,created_at) VALUES (?,?,?,?,?,?,?)');

  const txn = db.transaction(() => {
    for (const item of items) {
      updateStock.run(item.quantity, now, item.productId);
      insertLog.run(uuidv4(), item.productId, 'in', item.quantity, order.order_no, req.body.operator || '', now);
    }
    db.prepare('UPDATE purchase_orders SET status = ?, updated_at = ? WHERE id = ?').run('received', now, req.params.id);
  });
  txn();

  broadcast('order_updated');
  broadcast('inventory_updated');
  res.json({ success: true, status: 'received' });
});

// --- 销售订单 ---
app.get('/api/sales-orders', (req, res) => {
  const orders = db.prepare('SELECT * FROM sales_orders ORDER BY created_at DESC').all();
  res.json(orders.map(o => ({ ...o, items: JSON.parse(o.items || '[]') })));
});

app.post('/api/sales-orders', (req, res) => {
  const { orderNo, customerId, items, totalAmount, status, note, createdBy } = req.body;
  const id = req.body.id || uuidv4();
  const now = new Date().toISOString();
  const existing = db.prepare('SELECT * FROM sales_orders WHERE id = ?').get(id);
  if (existing) {
    db.prepare('UPDATE sales_orders SET order_no=?,customer_id=?,items=?,total_amount=?,status=?,note=?,updated_at=? WHERE id=?')
      .run(orderNo,customerId,JSON.stringify(items),totalAmount||0,status||'draft',note||'',now,id);
  } else {
    db.prepare('INSERT INTO sales_orders (id,order_no,customer_id,items,total_amount,status,note,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(id,orderNo,customerId,JSON.stringify(items),totalAmount||0,status||'draft',note||'',createdBy||'',now,now);
  }
  broadcast('order_updated');
  res.json({ id, orderNo, status: status || 'draft' });
});

app.delete('/api/sales-orders/:id', (req, res) => {
  db.prepare('DELETE FROM sales_orders WHERE id = ?').run(req.params.id);
  broadcast('order_updated');
  res.json({ success: true });
});

// 销售出库（扣库存）
app.post('/api/sales-orders/:id/ship', (req, res) => {
  const order = db.prepare('SELECT * FROM sales_orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: '订单不存在' });
  if (order.status !== 'confirmed') return res.status(400).json({ error: '只有已确认的订单才能发货' });

  const now = new Date().toISOString();
  const items = JSON.parse(order.items || '[]');

  // 检查库存
  for (const item of items) {
    const product = db.prepare('SELECT stock, name FROM products WHERE id = ?').get(item.productId);
    if (!product) return res.status(400).json({ error: `商品 ${item.productName} 不存在` });
    if (product.stock < item.quantity) return res.status(400).json({ error: `${product.name} 库存不足，当前库存 ${product.stock}` });
  }

  const updateStock = db.prepare('UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?');
  const insertLog = db.prepare('INSERT INTO inventory_logs (id,product_id,type,quantity,related_order,operator,created_at) VALUES (?,?,?,?,?,?,?)');

  const txn = db.transaction(() => {
    for (const item of items) {
      updateStock.run(item.quantity, now, item.productId);
      insertLog.run(uuidv4(), item.productId, 'out', item.quantity, order.order_no, req.body.operator || '', now);
    }
    db.prepare('UPDATE sales_orders SET status = ?, updated_at = ? WHERE id = ?').run('shipped', now, req.params.id);
  });
  txn();

  broadcast('order_updated');
  broadcast('inventory_updated');
  res.json({ success: true, status: 'shipped' });
});

// --- 库存流水 ---
app.get('/api/inventory-logs', (req, res) => {
  const { productId, limit } = req.query;
  let sql = 'SELECT * FROM inventory_logs';
  const params = [];
  if (productId) {
    sql += ' WHERE product_id = ?';
    params.push(productId);
  }
  sql += ' ORDER BY created_at DESC';
  if (limit) { sql += ' LIMIT ?'; params.push(parseInt(limit)); }
  res.json(db.prepare(sql).all(...params));
});

// 库存调整
app.post('/api/inventory/adjust', (req, res) => {
  const { productId, quantity, reason, operator } = req.body;
  const now = new Date().toISOString();
  const type = quantity >= 0 ? 'in' : 'out';
  const absQty = Math.abs(quantity);

  db.prepare('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?').run(quantity, now, productId);
  db.prepare('INSERT INTO inventory_logs (id,product_id,type,quantity,related_order,operator,created_at) VALUES (?,?,?,?,?,?,?)')
    .run(uuidv4(), productId, type, absQty, reason || '手动调整', operator || '', now);

  broadcast('inventory_updated');
  res.json({ success: true });
});

// --- 仪表盘统计 ---
app.get('/api/dashboard', (req, res) => {
  const now = new Date().toISOString();
  const thirtyDaysAgo = new Date(Date.now() - 30*86400000).toISOString();

  const productCount = db.prepare('SELECT COUNT(*) as cnt FROM products').get().cnt;
  const supplierCount = db.prepare('SELECT COUNT(*) as cnt FROM suppliers').get().cnt;
  const customerCount = db.prepare('SELECT COUNT(*) as cnt FROM customers').get().cnt;
  const lowStockCount = db.prepare('SELECT COUNT(*) as cnt FROM products WHERE stock < min_stock').get().cnt;

  const pendingPO = db.prepare("SELECT COUNT(*) as cnt FROM purchase_orders WHERE status IN ('draft','confirmed')").get().cnt;
  const pendingSO = db.prepare("SELECT COUNT(*) as cnt FROM sales_orders WHERE status IN ('draft','confirmed')").get().cnt;

  const totalPurchase = db.prepare("SELECT COALESCE(SUM(total_amount),0) as total FROM purchase_orders WHERE status='received' AND created_at >= ?").get(thirtyDaysAgo).total;
  const totalSales = db.prepare("SELECT COALESCE(SUM(total_amount),0) as total FROM sales_orders WHERE status IN ('shipped','completed') AND created_at >= ?").get(thirtyDaysAgo).total;

  res.json({
    productCount, supplierCount, customerCount,
    lowStockCount, pendingPO, pendingSO,
    totalPurchase, totalSales
  });
});

// --- 报表 ---
app.get('/api/reports/sales-trend', (req, res) => {
  const data = db.prepare(`
    SELECT DATE(created_at) as date,
           SUM(CASE WHEN status IN ('shipped','completed') THEN total_amount ELSE 0 END) as amount
    FROM sales_orders
    WHERE created_at >= DATE('now', '-30 days')
    GROUP BY DATE(created_at) ORDER BY date
  `).all();
  res.json(data);
});

app.get('/api/reports/hot-products', (req, res) => {
  const data = db.prepare(`
    SELECT p.name, p.category, SUM(soi.quantity) as total_qty, SUM(soi.total) as total_amount
    FROM sales_orders so, json_each(so.items) soi
    JOIN products p ON p.id = json_extract(soi.value, '$.productId')
    WHERE so.status IN ('shipped','completed')
    GROUP BY p.id ORDER BY total_qty DESC LIMIT 10
  `).all();
  res.json(data);
});

// --- 备份/恢复 ---
app.get('/api/backup', (req, res) => {
  const products = db.prepare('SELECT * FROM products').all();
  const suppliers = db.prepare('SELECT * FROM suppliers').all();
  const customers = db.prepare('SELECT * FROM customers').all();
  const users = db.prepare('SELECT * FROM users').all();
  const purchaseOrders = db.prepare('SELECT * FROM purchase_orders').all().map(o => ({ ...o, items: JSON.parse(o.items || '[]') }));
  const salesOrders = db.prepare('SELECT * FROM sales_orders').all().map(o => ({ ...o, items: JSON.parse(o.items || '[]') }));
  const inventoryLogs = db.prepare('SELECT * FROM inventory_logs').all();

  res.json({
    exportedAt: new Date().toISOString(),
    company: '北纬35°',
    products, suppliers, customers, users: users.map(u => ({ ...u, permissions: JSON.parse(u.permissions) })),
    purchaseOrders, salesOrders, inventoryLogs
  });
});

// --- 系统设置 ---
app.get('/api/settings', (req, res) => {
  const rows = db.prepare('SELECT * FROM settings').all();
  const settings = {};
  rows.forEach(r => { settings[r.key] = r.value; });
  res.json(settings);
});

app.post('/api/settings', (req, res) => {
  const { key, value } = req.body;
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, value);
  res.json({ success: true });
});

// ================================================================
// 启动服务
// ================================================================
const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`北纬35° ERP 后端服务已启动: http://0.0.0.0:${PORT}`);
  console.log(`数据库位置: ${DB_PATH}`);
});

// ================================================================
// 实时广播（Server-Sent Events 轻量替代 WebSocket）
// ================================================================
const clients = new Set();

app.get('/api/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'Access-Control-Allow-Origin': '*'
  });
  res.write(':ok\n\n');
  clients.add(res);
  req.on('close', () => clients.delete(res));
});

function broadcast(event) {
  const msg = `event: ${event}\ndata: ${JSON.stringify({ time: new Date().toISOString() })}\n\n`;
  clients.forEach(c => { try { c.write(msg); } catch(e) { clients.delete(c); } });
}

'use strict';
const { seed } = require('../db');
seed().then(n => { console.log(`Seeded ${n} products + coupons into Supabase.`); })
      .catch(e => { console.error('Seed failed:', e.message, '\nDid you run supabase/schema.sql first?'); process.exit(1); });

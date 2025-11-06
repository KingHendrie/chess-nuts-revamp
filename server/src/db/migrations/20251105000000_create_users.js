const { v4: uuidv4 } = require('uuid');

exports.up = function(knex) {
  return knex.schema.createTable('users', (t) => {
    t.increments('id').primary();
    t.string('uuid', 36).notNullable().unique().defaultTo(knex.raw(`(UUID())`));
    t.string('username').notNullable().unique();
    t.string('email').notNullable().unique();
    t.string('password_hash').notNullable();
    t.integer('elo').notNullable().defaultTo(1200);
    t.integer('wins').notNullable().defaultTo(0);
    t.integer('losses').notNullable().defaultTo(0);
    t.integer('draws').notNullable().defaultTo(0);
    t.timestamp('created_at').defaultTo(knex.fn.now());
    t.timestamp('updated_at').defaultTo(knex.fn.now());
    t.timestamp('last_seen');
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('users');
};

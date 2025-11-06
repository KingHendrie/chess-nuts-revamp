exports.up = function(knex) {
  return knex.schema.createTable('moves', (t) => {
    t.increments('id').primary();
    t.integer('game_id').unsigned().notNullable().references('id').inTable('games').onDelete('CASCADE');
    t.integer('ply').notNullable();
    t.string('san').notNullable();
    t.string('from_sq', 2).notNullable();
    t.string('to_sq', 2).notNullable();
    t.text('fen');
    t.timestamp('created_at').defaultTo(knex.fn.now());
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('moves');
};

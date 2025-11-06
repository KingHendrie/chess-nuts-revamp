exports.up = function(knex) {
  return knex.schema.createTable('elo_history', (t) => {
    t.increments('id').primary();
    t.integer('user_id').unsigned().notNullable().references('id').inTable('users').onDelete('CASCADE');
    t.integer('delta').notNullable();
    t.integer('opponent_id').unsigned().references('id').inTable('users').onDelete('SET NULL');
    t.integer('new_elo').notNullable();
    t.integer('old_elo').notNullable();
    t.integer('game_id').unsigned().references('id').inTable('games').onDelete('SET NULL');
    t.timestamp('created_at').defaultTo(knex.fn.now());
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('elo_history');
};

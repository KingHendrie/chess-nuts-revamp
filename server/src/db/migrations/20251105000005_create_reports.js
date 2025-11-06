exports.up = function(knex) {
  return knex.schema.createTable('reports', (t) => {
    t.increments('id').primary();
    t.integer('reporter_user_id').unsigned().notNullable().references('id').inTable('users').onDelete('CASCADE');
    t.integer('game_id').unsigned().references('id').inTable('games').onDelete('SET NULL');
    t.text('message');
    t.timestamps(true, true);
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('reports');
};

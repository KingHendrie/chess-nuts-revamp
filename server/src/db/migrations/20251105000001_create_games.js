exports.up = function(knex) {
  return knex.schema.createTable('games', (t) => {
    t.increments('id').primary();
    t.string('uuid', 36).notNullable().unique().defaultTo(knex.raw(`(UUID())`));
    t.integer('white_user_id').unsigned().references('id').inTable('users').onDelete('SET NULL');
    t.integer('black_user_id').unsigned().references('id').inTable('users').onDelete('SET NULL');
    t.enu('result', ['white','black','draw','abandoned','forfeit']).nullable();
    t.text('moves_pgn');
    t.integer('move_count').defaultTo(0);
    t.boolean('private').defaultTo(false);
    t.string('invite_uuid', 36);
    t.timestamp('started_at');
    t.timestamp('finished_at');
    t.timestamp('created_at').defaultTo(knex.fn.now());
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('games');
};

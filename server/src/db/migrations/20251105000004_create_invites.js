exports.up = function(knex) {
  return knex.schema.createTable('invites', (t) => {
    t.increments('id').primary();
    t.string('invite_uuid', 36).notNullable().unique();
    t.integer('created_by_user_id').unsigned().notNullable().references('id').inTable('users').onDelete('CASCADE');
    t.string('game_uuid', 36);
    t.timestamp('expires_at');
    t.integer('used_by_user_id').unsigned().references('id').inTable('users').onDelete('SET NULL');
    t.timestamps(true, true);
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('invites');
};

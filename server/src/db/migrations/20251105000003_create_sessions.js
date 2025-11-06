exports.up = function(knex) {
  return knex.schema.createTable('sessions', (t) => {
    t.increments('id').primary();
    t.string('game_uuid', 36).notNullable();
    t.string('white_uuid', 36);
    t.string('black_uuid', 36);
    t.text('state_json');
    t.timestamp('last_heartbeat');
    t.enu('status', ['in_progress','completed','abandoned']).defaultTo('in_progress');
    t.timestamps(true, true);
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('sessions');
};

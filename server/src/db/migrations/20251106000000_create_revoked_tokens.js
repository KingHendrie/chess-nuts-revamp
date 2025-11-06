exports.up = function(knex) {
  return knex.schema.createTable('revoked_tokens', function(table) {
    table.increments('id').primary();
    table.string('jti').notNullable().unique();
    table.timestamp('revoked_at').notNullable().defaultTo(knex.fn.now());
    table.timestamp('expires_at').nullable();
  });
};

exports.down = function(knex) {
  return knex.schema.dropTableIfExists('revoked_tokens');
};

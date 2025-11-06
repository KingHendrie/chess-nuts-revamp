require('dotenv').config({ path: require('path').resolve(__dirname, '../../../.env') });
const mysql = require('mysql2/promise');

async function createDatabase() {
  try {
    console.log(`Attempting to create database: ${process.env.DB_NAME}`);
    const connection = await mysql.createConnection({
      host: process.env.DB_HOST,
      port: process.env.DB_PORT,
      user: process.env.DB_USER,
      password: process.env.DB_PASS,
    });

    await connection.query(`CREATE DATABASE IF NOT EXISTS \`${process.env.DB_NAME}\``);
    console.log(`Database "${process.env.DB_NAME}" created or already exists.`);
    await connection.end();
  } catch (error) {
    console.error('Error creating database:', error);
    // If the error is that the user does not have permission,
    // we should inform them.
    if (error.code === 'ER_DBACCESS_DENIED_ERROR' || error.code === 'ER_ACCESS_DENIED_ERROR') {
        console.error(`\nHint: The user '${process.env.DB_USER}' may not have permission to create databases.`);
    }
    process.exit(1);
  }
}

createDatabase();

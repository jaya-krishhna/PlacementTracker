// Runs ONCE, when the mongo container starts with an empty data volume.
// Creates the app's own user with access to its database only (not root).
const dbName = process.env.MONGO_INITDB_DATABASE || 'placement_tracker';

db.getSiblingDB(dbName).createUser({
  user: 'pt_app',
  pwd: process.env.MONGO_APP_PASSWORD,
  roles: [{ role: 'readWrite', db: dbName }],
});

print(`Created user pt_app with readWrite on ${dbName}`);
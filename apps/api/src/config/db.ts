import "dotenv/config";
import {Pool} from "pg";

export const pool= new Pool({
    connectionString: process.env.DATABASE_URL,
    // Fail fast instead of leaving requests hanging when the database is unreachable.
    connectionTimeoutMillis: 10_000,
    ssl:{
        rejectUnauthorized: false
    },
});
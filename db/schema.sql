-- Skema Absensi. Idempotent: aman dijalankan berulang.
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  nama          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin','dosen','mahasiswa')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS students (
  id       SERIAL PRIMARY KEY,
  nim      TEXT NOT NULL UNIQUE,
  nama     TEXT NOT NULL,
  kelas    TEXT,
  user_id  INT UNIQUE REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS courses (
  id         SERIAL PRIMARY KEY,
  kode       TEXT NOT NULL UNIQUE,
  nama       TEXT NOT NULL,
  dosen_id   INT REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS enrollments (
  student_id INT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  course_id  INT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  PRIMARY KEY (student_id, course_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  id              SERIAL PRIMARY KEY,
  course_id       INT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  pertemuan_ke    INT NOT NULL,
  tanggal         DATE NOT NULL DEFAULT CURRENT_DATE,
  code            TEXT,
  code_expires_at TIMESTAMPTZ,
  status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  UNIQUE (course_id, pertemuan_ke)
);

CREATE TABLE IF NOT EXISTS attendances (
  id          SERIAL PRIMARY KEY,
  session_id  INT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  student_id  INT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  status      TEXT NOT NULL CHECK (status IN ('Hadir','Izin','Sakit','Alpha')),
  via         TEXT NOT NULL DEFAULT 'dosen' CHECK (via IN ('self','dosen')),
  waktu_catat TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (session_id, student_id)
);

-- Outbox: antrean sinkronisasi ke Google Sheets
CREATE TABLE IF NOT EXISTS sync_queue (
  id            SERIAL PRIMARY KEY,
  attendance_id INT NOT NULL REFERENCES attendances(id) ON DELETE CASCADE,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','synced','failed')),
  attempts      INT NOT NULL DEFAULT 0,
  last_error    TEXT,
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  alerted       BOOLEAN NOT NULL DEFAULT false,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sync_pending ON sync_queue (status, next_retry_at);

-- Pembatasan percobaan login (serverless tidak punya memori bersama, jadi disimpan di DB)
CREATE TABLE IF NOT EXISTS login_attempts (
  key          TEXT PRIMARY KEY,           -- "ip|email"
  attempts     INT NOT NULL DEFAULT 0,
  first_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_until TIMESTAMPTZ
);

-- MindGit / GitHub Manager database schema
-- Voer dit uit in MariaDB voordat je de server start.
--
-- mysql -u root -p < schema.sql
-- of via een database management tool.

CREATE DATABASE IF NOT EXISTS github
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE github;

-- Gebruikers voor het dashboard
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(50) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  github_user VARCHAR(100) DEFAULT '',
  github_token_encrypted TEXT,
  language VARCHAR(5) NOT NULL DEFAULT 'nl',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Meerdere GitHub accounts per dashboard gebruiker
CREATE TABLE IF NOT EXISTS github_accounts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  label VARCHAR(50) NOT NULL,
  github_user VARCHAR(100) NOT NULL,
  github_token_encrypted TEXT NOT NULL,
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE KEY unique_user_label (user_id, label)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Repositories die worden beheerd
CREATE TABLE IF NOT EXISTS repos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT,
  account_id INT DEFAULT NULL,
  name VARCHAR(100) NOT NULL,
  path VARCHAR(500) NOT NULL,
  remote VARCHAR(200) DEFAULT '',
  group_name VARCHAR(100) DEFAULT '',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (account_id) REFERENCES github_accounts(id) ON DELETE SET NULL,
  UNIQUE KEY unique_user_path (user_id, path)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Instellingen (key/value). Het globale GitHub token wordt versleuteld opgeslagen.
-- Per-gebruiker tokens in de users tabel overschrijven deze waardes.
CREATE TABLE IF NOT EXISTS settings (
  skey VARCHAR(50) PRIMARY KEY,
  svalue TEXT,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Sync logboek per repository
CREATE TABLE IF NOT EXISTS sync_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  repo_id INT NOT NULL,
  action VARCHAR(50) NOT NULL,
  message TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (repo_id) REFERENCES repos(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE DATABASE staff_management;
USE staff_management;

CREATE TABLE users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(120) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('employee', 'manager', 'admin') DEFAULT 'employee',
    phone VARCHAR(20),
    location VARCHAR(100),
    is_active BOOLEAN DEFAULT TRUE,
    two_fa_enabled BOOLEAN DEFAULT FALSE,           -- For admin
    two_fa_secret VARCHAR(32),                      -- TOTP secret
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE attendance (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT,
    date DATE NOT NULL,
    status ENUM('present', 'absent', 'late') DEFAULT NULL,
    marked_at DATETIME,
    FOREIGN KEY (user_id) REFERENCES users(id)
);

-- Test Users
INSERT INTO users (name, email, password_hash, role, two_fa_enabled, two_fa_secret) 
VALUES 
('Admin User', 'vazidtech@gmail.com', 'scrypt:32768:8:1$1jaaMrvOUK5r2LbS$05be4bd553820c4d0e5f8ba550f6fac9df4d4879700ab1089d753e894cff2212f6786ef159a13f8f2a33d62adcc7366c139a8a17d20e14b2121cda78f50cf1e6', 'admin', TRUE, 'JBSWY3DPEHPK3PXP'),  -- secret for testing
('Manager', 'afreedshaik247@gmail.com', 'scrypt:32768:8:1$1jaaMrvOUK5r2LbS$05be4bd553820c4d0e5f8ba550f6fac9df4d4879700ab1089d753e894cff2212f6786ef159a13f8f2a33d62adcc7366c139a8a17d20e14b2121cda78f50cf1e6', 'manager', FALSE, NULL),
('Employee', 'afreedsk247@gmail.com', 'scrypt:32768:8:1$1jaaMrvOUK5r2LbS$05be4bd553820c4d0e5f8ba550f6fac9df4d4879700ab1089d753e894cff2212f6786ef159a13f8f2a33d62adcc7366c139a8a17d20e14b2121cda78f50cf1e6', 'employee', FALSE, NULL);

show tables;
select * from users;
select * from attendance;
select * from notifications;
select * from leave_requests;
select * from work_reports;
desc users;
ALTER TABLE users
ADD COLUMN temp_otp VARCHAR(10);
ALTER TABLE users ADD COLUMN profile_image LONGBLOB;
ALTER TABLE users
  ADD COLUMN designation VARCHAR(100) NULL,
  ADD COLUMN department  VARCHAR(100) NULL;
update users set email="shaikafzalsk123@gmail.com" where id=1;
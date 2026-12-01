<?php
declare(strict_types=1);
require dirname(__DIR__) . '/backend/bootstrap.php';
start_session();
header('Cache-Control: no-store');
header('X-Frame-Options: DENY');
$error = '';
try {
    $user = current_user();
    if ($user && $user['role'] === 'trainer') {
        header('Location: index.php');
        exit;
    }
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        if (!csrf_valid(is_string($_POST['csrf'] ?? null) ? $_POST['csrf'] : null)) {
            $error = 'Your form expired. Please try again.';
        } elseif (!throttle('trainer-login', 10, 600)) {
            http_response_code(429);
            $error = 'Too many attempts. Try again in 10 minutes.';
        } else {
            $email = is_string($_POST['email'] ?? null) ? strtolower(trim($_POST['email'])) : '';
            $password = is_string($_POST['password'] ?? null) ? $_POST['password'] : '';
            $query = database()->prepare("SELECT u.* FROM users u JOIN trainers t ON t.user_id = u.id WHERE u.email = ? AND u.role = 'trainer'");
            $query->execute([$email]);
            $found = $query->fetch();
            // Always run password_verify so response time does not reveal which emails exist.
            $verified = password_verify($password, $found['password_hash'] ?? '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2uheWG/igi.');
            if ($verified && $found) {
                if (password_needs_rehash($found['password_hash'], PASSWORD_DEFAULT)) {
                    $found['password_hash'] = password_hash($password, PASSWORD_DEFAULT);
                    database()->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([$found['password_hash'], $found['id']]);
                }
                session_regenerate_id(true);
                $_SESSION['user_id'] = $found['id'];
                $_SESSION['csrf'] = bin2hex(random_bytes(32));
                $_SESSION['password_stamp'] = hash('sha256', $found['password_hash']);
                header('Location: index.php');
                exit;
            }
            $error = 'Email or password is incorrect, or this account is not a trainer account.';
        }
    }
} catch (Throwable $exception) {
    error_log($exception->getMessage());
    http_response_code(503);
    $error = 'The service is unavailable. Please try again shortly.';
}
?>
<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Trainer sign in — FORM</title><link rel="stylesheet" href="../style.css"><link rel="stylesheet" href="../account/style.css"></head>
<body class="member-auth">
<a class="auth-back" href="../index.html">← Back to the club</a>
<main class="auth-layout">
    <section class="auth-story"><a class="logo" href="../index.html"><span class="logo-mark" aria-hidden="true">ƒ</span> FORM<span class="logo-caption">FITNESS CLUB</span></a><p class="eyebrow">COACHING TEAM</p><h1>Your classes.<br>Your <em>people.</em></h1><p>See who is coming, check the room and mark attendance after each session.</p><span class="auth-stamp">FORM / TRAINER ACCESS</span></section>
    <section class="auth-card" aria-labelledby="auth-title"><p class="eyebrow">TRAINER ACCESS</p><h2 id="auth-title">Welcome back.</h2><p>Sign in with the account created by the club administrator.</p>
        <?php if ($error !== ''): ?><p class="form-status form-status--error" role="alert"><?= escape($error) ?></p><?php endif; ?>
        <form method="post" action="login.php" class="stacked-form">
            <input type="hidden" name="csrf" value="<?= escape($_SESSION['csrf']) ?>">
            <label>Email address<input type="email" name="email" maxlength="200" autocomplete="username" required value="<?= escape(is_string($_POST['email'] ?? null) ? $_POST['email'] : '') ?>"></label>
            <label>Password<input type="password" name="password" maxlength="72" autocomplete="current-password" required></label>
            <button class="button" type="submit">Sign in <span aria-hidden="true">↗</span></button>
        </form>
        <p class="field-hint">Members sign in <a href="../account/login.php">here</a>. Administrators use <a href="../admin/login.php">staff access</a>.</p>
    </section>
</main></body></html>

<?php
declare(strict_types=1);
// Trainers now use the shared staff sign-in; keep this address working for old links.
header('Location: ../admin/login.php', true, 301);
exit;

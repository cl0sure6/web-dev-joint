<?php
declare(strict_types=1);

/*
 * Statistical reports for the administration "Reports" page (api.php?action=admin-reports).
 * Every query is a prepared statement. The reporting period is passed once through the
 * `period` CTE, so no parameter value is ever concatenated into SQL.
 *
 * Each key in the returned array is one report; the admin page renders them as tables.
 */

const REPORT_BOOKINGS_CTE = "period AS (SELECT CAST(? AS date) AS d_from, CAST(? AS date) AS d_to),
    all_bookings AS (
        SELECT b.schedule_id, b.date, b.user_id, b.attendance
        FROM bookings b CROSS JOIN period p
        WHERE b.status = 'confirmed' AND b.date BETWEEN p.d_from AND p.d_to
    )";

function report_rows(PDO $db, string $sql, array $params): array
{
    $query = $db->prepare($sql);
    $query->execute($params);
    return $query->fetchAll();
}

function admin_reports(PDO $db, string $from, string $to): array
{
    $period = [$from, $to];
    $today = date('Y-m-d');

    return [
        // 1. Multi-table JOIN + LEFT JOIN + COUNT/AVG + GROUP BY: how full each class is.
        'class_popularity' => report_rows($db, 'WITH ' . REPORT_BOOKINGS_CTE . "
            SELECT c.name AS class, COALESCE(t.name, 'Unassigned') AS trainer, c.capacity,
                   COUNT(DISTINCT s.id) AS weekly_sessions,
                   COUNT(ab.schedule_id) AS bookings,
                   COUNT(DISTINCT ab.schedule_id::text || ':' || ab.date::text) AS sessions_with_bookings,
                   ROUND(COUNT(ab.schedule_id)::numeric / NULLIF(COUNT(DISTINCT ab.schedule_id::text || ':' || ab.date::text), 0), 1) AS avg_per_session,
                   ROUND(100.0 * COUNT(ab.schedule_id) / NULLIF(COUNT(DISTINCT ab.schedule_id::text || ':' || ab.date::text) * c.capacity, 0), 1) AS fill_rate_pct
            FROM classes c
            LEFT JOIN trainers t ON t.id = c.trainer_id
            LEFT JOIN schedule s ON s.class_id = c.id
            LEFT JOIN all_bookings ab ON ab.schedule_id = s.id
            GROUP BY c.id, c.name, t.name, c.capacity
            ORDER BY bookings DESC, c.name", $period),

        // 2. LEFT JOIN across four tables + SUM/COUNT: trainers without classes still appear.
        'trainer_workload' => report_rows($db, 'WITH ' . REPORT_BOOKINGS_CTE . ",
            per_slot AS (SELECT schedule_id, COUNT(*) AS n FROM all_bookings GROUP BY schedule_id)
            SELECT t.name AS trainer, t.specialization,
                   COUNT(DISTINCT c.id) AS classes,
                   COUNT(s.id) AS weekly_sessions,
                   COALESCE(SUM(c.duration) FILTER (WHERE s.id IS NOT NULL), 0) AS weekly_minutes,
                   COALESCE(SUM(ps.n), 0) AS bookings_in_period
            FROM trainers t
            LEFT JOIN classes c ON c.trainer_id = t.id
            LEFT JOIN schedule s ON s.class_id = c.id
            LEFT JOIN per_slot ps ON ps.schedule_id = s.id
            GROUP BY t.id, t.name, t.specialization
            ORDER BY weekly_minutes DESC, t.name", $period),

        // 3. JOIN + SUM/AVG/MAX + GROUP BY ... HAVING: plans that earned money in the period.
        'revenue_by_plan' => report_rows($db, "WITH period AS (SELECT CAST(? AS date) AS d_from, CAST(? AS date) AS d_to)
            SELECT m.name AS plan, m.price AS list_price,
                   COUNT(p.id) AS payments,
                   SUM(p.amount) AS revenue,
                   ROUND(AVG(p.amount)) AS avg_payment,
                   MAX(p.paid_at)::date AS last_payment
            FROM memberships m
            JOIN user_memberships um ON um.membership_id = m.id
            JOIN payments p ON p.user_membership_id = um.id
            CROSS JOIN period
            WHERE p.paid_at::date BETWEEN period.d_from AND period.d_to
            GROUP BY m.id, m.name, m.price
            HAVING SUM(p.amount) > 0
            ORDER BY revenue DESC", $period),

        // 4. Date-based statistics: bookings, active members and revenue per month.
        'monthly_trend' => report_rows($db, 'WITH ' . REPORT_BOOKINGS_CTE . ",
            months AS (SELECT generate_series(date_trunc('month', p.d_from), date_trunc('month', p.d_to), interval '1 month')::date AS month FROM period p),
            revenue AS (SELECT date_trunc('month', paid_at)::date AS month, SUM(amount) AS total FROM payments GROUP BY 1)
            SELECT to_char(mo.month, 'YYYY-MM') AS month,
                   COUNT(ab.schedule_id) AS bookings,
                   COUNT(DISTINCT ab.user_id) AS active_members,
                   COALESCE(MAX(r.total), 0) AS revenue
            FROM months mo
            LEFT JOIN all_bookings ab ON date_trunc('month', ab.date)::date = mo.month
            LEFT JOIN revenue r ON r.month = mo.month
            GROUP BY mo.month
            ORDER BY mo.month", $period),

        // 5. Date functions + GROUP BY: busiest weekdays.
        'weekday_load' => report_rows($db, 'WITH ' . REPORT_BOOKINGS_CTE . "
            SELECT EXTRACT(ISODOW FROM ab.date)::int AS weekday_no,
                   to_char(ab.date, 'FMDay') AS weekday,
                   COUNT(*) AS bookings,
                   COUNT(DISTINCT ab.date) AS days,
                   ROUND(COUNT(*)::numeric / COUNT(DISTINCT ab.date), 1) AS avg_per_day
            FROM all_bookings ab
            GROUP BY 1, 2
            ORDER BY 1", $period),

        // 6. Subquery inside HAVING: members who book more than the average member.
        'top_members' => report_rows($db, "WITH period AS (SELECT CAST(? AS date) AS d_from, CAST(? AS date) AS d_to)
            SELECT u.name AS member, u.email,
                   COUNT(*) AS bookings,
                   MIN(b.date) AS first_class, MAX(b.date) AS last_class,
                   COUNT(DISTINCT s.class_id) AS different_classes
            FROM users u
            JOIN bookings b ON b.user_id = u.id AND b.status = 'confirmed'
            JOIN schedule s ON s.id = b.schedule_id
            CROSS JOIN period p
            WHERE b.date BETWEEN p.d_from AND p.d_to
            GROUP BY u.id, u.name, u.email
            HAVING COUNT(*) >= (
                SELECT AVG(cnt) FROM (
                    SELECT COUNT(*) AS cnt FROM bookings b2 CROSS JOIN period p2
                    WHERE b2.status = 'confirmed' AND b2.date BETWEEN p2.d_from AND p2.d_to
                    GROUP BY b2.user_id
                ) per_member
            )
            ORDER BY bookings DESC, u.name
            LIMIT 10", $period),

        // 7. NOT EXISTS subquery + LEFT JOIN: members with no class in the last 30 days
        //    and nothing booked ahead (an upcoming booking counts as activity).
        'inactive_members' => report_rows($db, "SELECT u.name AS member, u.email, u.created_at::date AS joined,
                   (SELECT MAX(b.date) FROM bookings b WHERE b.user_id = u.id AND b.status = 'confirmed') AS last_booking,
                   COALESCE(m.name, 'No active plan') AS membership
            FROM users u
            LEFT JOIN user_memberships um ON um.user_id = u.id AND um.status = 'active'
                 AND CAST(? AS date) BETWEEN um.starts_on AND um.ends_on
            LEFT JOIN memberships m ON m.id = um.membership_id
            WHERE u.role = 'user'
              AND NOT EXISTS (
                  SELECT 1 FROM bookings b
                  WHERE b.user_id = u.id AND b.status = 'confirmed'
                    AND b.date >= CAST(? AS date) - 30
              )
            ORDER BY last_booking NULLS FIRST, u.name", [$today, $today]),

        // 8. Date-based query with several conditions: memberships ending within 14 days.
        'expiring_memberships' => report_rows($db, "SELECT u.name AS member, u.email, m.name AS plan,
                   um.starts_on, um.ends_on, (um.ends_on - CAST(? AS date)) AS days_left
            FROM user_memberships um
            JOIN users u ON u.id = um.user_id
            JOIN memberships m ON m.id = um.membership_id
            WHERE um.status = 'active'
              AND um.ends_on BETWEEN CAST(? AS date) AND CAST(? AS date) + 14
              AND NOT EXISTS (
                  SELECT 1 FROM user_memberships nxt
                  WHERE nxt.user_id = um.user_id AND nxt.status = 'active' AND nxt.starts_on > um.ends_on
              )
            ORDER BY um.ends_on, u.name", [$today, $today, $today]),

        // 9. Filtering + sorting on multiple conditions: busiest upcoming sessions (next 7 days).
        'busy_sessions' => report_rows($db, "WITH days AS (
                SELECT d::date AS date FROM generate_series(CAST(? AS date), CAST(? AS date) + 6, interval '1 day') d
            ), occupancy AS (
                SELECT s.id, d.date, s.start_time, s.room, c.name AS class, c.capacity,
                    (SELECT COUNT(*) FROM bookings b WHERE b.schedule_id = s.id AND b.date = d.date AND b.status = 'confirmed') AS booked
                FROM days d
                JOIN schedule s ON s.weekday = EXTRACT(ISODOW FROM d.date)
                JOIN classes c ON c.id = s.class_id
            )
            SELECT date, start_time, class, room, booked, capacity,
                   ROUND(100.0 * booked / capacity, 1) AS fill_rate_pct
            FROM occupancy
            WHERE booked > 0 AND 100.0 * booked / capacity >= 50
            ORDER BY fill_rate_pct DESC, date, start_time
            LIMIT 15", [$today, $today]),

        // 10. AVG/COUNT by month: published review ratings.
        'ratings_by_month' => report_rows($db, "WITH period AS (SELECT CAST(? AS date) AS d_from, CAST(? AS date) AS d_to)
            SELECT to_char(date_trunc('month', r.created_at), 'YYYY-MM') AS month,
                   COUNT(*) AS reviews,
                   ROUND(AVG(r.rating), 2) AS avg_rating,
                   COUNT(*) FILTER (WHERE r.rating <= 2) AS low_ratings
            FROM reviews r CROSS JOIN period p
            WHERE r.published = 1 AND r.created_at::date BETWEEN p.d_from AND p.d_to
            GROUP BY 1
            ORDER BY 1", $period),

        // 11. Attendance marked by trainers: JOIN + LEFT JOIN + conditional aggregates + HAVING.
        'attendance_by_class' => report_rows($db, "WITH period AS (SELECT CAST(? AS date) AS d_from, LEAST(CAST(? AS date), CAST(? AS date)) AS d_to),
            past AS (
                SELECT b.schedule_id, b.attendance FROM bookings b CROSS JOIN period p
                WHERE b.status = 'confirmed' AND b.date BETWEEN p.d_from AND p.d_to
            )
            SELECT c.name AS class, COALESCE(t.name, 'Unassigned') AS trainer,
                   COUNT(*) AS bookings,
                   COUNT(*) FILTER (WHERE past.attendance = 'present') AS present,
                   COUNT(*) FILTER (WHERE past.attendance = 'absent') AS absent,
                   COUNT(*) FILTER (WHERE past.attendance IS NULL) AS not_marked,
                   ROUND(100.0 * COUNT(*) FILTER (WHERE past.attendance = 'absent')
                         / NULLIF(COUNT(past.attendance), 0), 1) AS no_show_pct
            FROM past
            JOIN schedule s ON s.id = past.schedule_id
            JOIN classes c ON c.id = s.class_id
            LEFT JOIN trainers t ON t.id = c.trainer_id
            GROUP BY c.id, c.name, t.name
            HAVING COUNT(*) > 0
            ORDER BY no_show_pct DESC NULLS LAST, c.name", [$from, $to, $today]),

        // 12. Summary figures for the top of the page (scalar subqueries).
        'summary' => report_rows($db, 'WITH ' . REPORT_BOOKINGS_CTE . "
            SELECT (SELECT COUNT(*) FROM users WHERE role = 'user') AS members,
                   (SELECT COUNT(*) FROM all_bookings) AS bookings,
                   (SELECT COALESCE(SUM(amount), 0) FROM payments, period WHERE paid_at::date BETWEEN period.d_from AND period.d_to) AS revenue,
                   (SELECT COUNT(*) FROM user_memberships WHERE status = 'active' AND CAST(? AS date) BETWEEN starts_on AND ends_on) AS active_memberships", [...$period, $today]),
    ];
}

/**
 * Server-side search, filtering, sorting and pagination of all reservations
 * (api.php?action=admin-bookings). Column names for ORDER BY come from a whitelist.
 */
function admin_booking_page(PDO $db, array $filters): array
{
    $sortable = ['date' => 'date', 'time' => 'start_time', 'member' => 'member', 'class' => 'class_name', 'status' => 'status', 'created' => 'created_at'];
    $sort = $sortable[$filters['sort']] ?? 'date';
    $direction = $filters['dir'] === 'asc' ? 'ASC' : 'DESC';
    $perPage = 10;

    $where = [];
    $params = [];
    if ($filters['search'] !== '') {
        $where[] = '(member ILIKE ? OR email ILIKE ? OR class_name ILIKE ?)';
        $like = '%' . addcslashes($filters['search'], '%_\\') . '%';
        array_push($params, $like, $like, $like);
    }
    if (in_array($filters['status'], ['confirmed', 'cancelled'], true)) {
        $where[] = 'status = ?';
        $params[] = $filters['status'];
    }
    if ($filters['from'] !== '') { $where[] = 'date >= CAST(? AS date)'; $params[] = $filters['from']; }
    if ($filters['to'] !== '') { $where[] = 'date <= CAST(? AS date)'; $params[] = $filters['to']; }
    $whereSql = $where ? 'WHERE ' . implode(' AND ', $where) : '';

    $base = "WITH everything AS (
            SELECT b.id, b.date, b.status, b.created_at, b.attendance, u.name AS member, u.email,
                   c.name AS class_name, s.start_time, s.room
            FROM bookings b JOIN users u ON u.id = b.user_id
            JOIN schedule s ON s.id = b.schedule_id JOIN classes c ON c.id = s.class_id
        )";
    $count = $db->prepare("$base SELECT COUNT(*) FROM everything $whereSql");
    $count->execute($params);
    $total = (int) $count->fetchColumn();
    $pages = max(1, (int) ceil($total / $perPage));
    $page = min(max(1, $filters['page']), $pages);

    $rows = $db->prepare("$base SELECT * FROM everything $whereSql ORDER BY $sort $direction, start_time, id DESC LIMIT $perPage OFFSET " . (($page - 1) * $perPage));
    $rows->execute($params);
    return ['rows' => $rows->fetchAll(), 'total' => $total, 'page' => $page, 'pages' => $pages, 'per_page' => $perPage];
}

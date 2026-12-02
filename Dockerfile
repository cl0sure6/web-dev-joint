# Production image for Render (or any Docker host): PHP 8.4 + Apache + PostgreSQL driver.
# Database settings come from the CLUB_DB_* environment variables (see README, "Deployment").
FROM php:8.4-apache

# PostgreSQL extensions for PDO; libpq stays installed because the extensions link against it.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libpq-dev \
    && docker-php-ext-install pdo_pgsql pgsql \
    && rm -rf /var/lib/apt/lists/*

# Production PHP settings: errors go to the log, never to the visitor.
RUN cp "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"

# Apache: allow the project's .htaccess rules (they block backend/, scripts/, config*.php, .sql),
# and treat requests that reached the hosting proxy over HTTPS as HTTPS, so the session
# cookie gets the Secure flag.
RUN a2enmod rewrite headers \
    && sed -ri 's#(<Directory /var/www/>[^<]*AllowOverride) None#\1 All#' /etc/apache2/apache2.conf \
    && printf '%s\n' \
        'SetEnvIf X-Forwarded-Proto "^https$" HTTPS=on' \
        'ServerTokens Prod' \
        'ServerSignature Off' \
        > /etc/apache2/conf-enabled/zz-form-club.conf

COPY --chown=www-data:www-data . /var/www/html/

# Render tells the container which port to use in $PORT (default 10000); locally it is 80.
ENV PORT=80
CMD ["sh", "-c", "sed -i \"s/^Listen .*/Listen ${PORT}/\" /etc/apache2/ports.conf && sed -i \"s/<VirtualHost \\*:[0-9]*>/<VirtualHost *:${PORT}>/\" /etc/apache2/sites-available/000-default.conf && exec apache2-foreground"]

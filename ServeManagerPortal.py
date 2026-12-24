"""Portable authenticated Eejo portal. Requires Python 3.10+; no pip packages."""

import argparse
import getpass
from pathlib import Path

from _server.WebServerLib import WebServer


def create_account(server, username):
    username = username.strip()
    if not username or len(username) > 64:
        raise SystemExit('Username must be 1-64 characters.')
    if server.login_configured and input(f'A login already exists ({server.username}). Replace it? Type yes: ').strip().lower() != 'yes':
        raise SystemExit('No changes made.')
    password = getpass.getpass('New password (8-256 characters): ')
    if not 8 <= len(password) <= 256:
        raise SystemExit('Password must be 8-256 characters.')
    if getpass.getpass('Repeat password: ') != password:
        raise SystemExit('Passwords did not match.')
    server._save_first_login(username, password)
    print(f'Manager login saved for {username}. Start the portal and sign in.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--host', default='0.0.0.0', help='Bind address (default: all network interfaces).')
    parser.add_argument('--port', type=int, default=8080, help='HTTP port (default: 8080).')
    parser.add_argument('--create-account', metavar='USERNAME', help='Create or replace the manager login from this terminal, then exit.')
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error('port must be between 1 and 65535')
    root = Path(__file__).resolve().parent
    server = WebServer(host=args.host, port=args.port, relative_webroot=str(root))
    if args.create_account:
        create_account(server, args.create_account)
        return
    print(f'Portal folder: {root}', flush=True)
    print(f'On this computer: http://localhost:{args.port}/login', flush=True)
    print(f'On your trusted LAN: http://<this-computer-IP>:{args.port}/login', flush=True)
    print('First account: use localhost on this computer, or run: python ServeManagerPortal.py --create-account USERNAME', flush=True)
    print('Keep this terminal open. Press Ctrl+C to stop.', flush=True)
    try:
        server.start()
    except KeyboardInterrupt:
        print('\nPortal stopped.')
    except OSError as error:
        raise SystemExit(f'Cannot start portal: {error}. Check the bind address or choose another --port.')


if __name__ == '__main__':
    main()
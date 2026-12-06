import hashlib
import hmac
import secrets

def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()

def password_hash(password, salt=None):
    salt = salt or secrets.token_hex(16)
    derived = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 600_000)
    return salt + ":" + derived.hex()

def verify_password(password, saved):
    return hmac.compare_digest(password_hash(password, saved.split(":")[0]), saved)

def new_token():
    return secrets.token_urlsafe(32)

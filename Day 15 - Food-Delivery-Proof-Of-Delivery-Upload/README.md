# Food Delivery Dashboard — Safe File Upload & Storage

A safe **Proof-of-Delivery (POD) photo** upload and retrieval flow for the **Food Delivery Dashboard**, allowing assigned couriers to attach delivery photos when marking an order `delivered`.

## Quick Start

```bash
cd "Day 15 - Food-Delivery-Proof-Of-Delivery-Upload"
npm test
```

## Safe Upload Flow Diagram

```mermaid
flowchart TD
    A["Courier POST /api/orders/:id/proof-of-delivery"] --> B{"Auth & Assigned Courier?"}
    B -- No --> C["401 / 403 FORBIDDEN_COURIER"]
    B -- Yes --> D{"Order out_for_delivery?"}
    D -- No --> E["409 INVALID_ORDER_STATE"]
    D -- Yes --> F{"Stream <= MAX_BYTES (2 MB)?"}
    F -- No --> G["413 PAYLOAD_TOO_LARGE (abort stream)"]
    F -- Yes --> H{"Magic Bytes = JPEG/PNG/WebP?"}
    H -- No --> I["415 UNSUPPORTED_MEDIA_TYPE"]
    H -- Yes --> J["Generate UUID Key: orderId-uuid.ext"]
    J --> K["Atomic Write (.tmp -> rename) in private-pod/"]
    K -- Error --> L["Unlink .tmp -> 500 STORAGE_WRITE_FAILED"]
    K -- OK --> M["Mark Order delivered -> 201 Created"]
```

## Security Controls Applied

1. **Type & Size Validation (`detectImageType`, `readBinaryBody`)**:
   - Aborts the incoming stream immediately if it exceeds `MAX_UPLOAD_BYTES` (`413 PAYLOAD_TOO_LARGE`).
   - Inspects **magic bytes** (JPEG `FF D8 FF`, PNG `89 50 4E 47`, WebP `RIFF....WEBP`) instead of trusting `Content-Type` or filename extensions, blocking disguised HTML/script payloads (`415 UNSUPPORTED_MEDIA_TYPE`).
2. **Non-User-Controlled Filenames**:
   - Completely ignores client-supplied filenames (`../../etc/passwd.png`) and generates `<orderId>-<uuid>.<ext>` using the magic-byte-verified extension.
3. **Storage Separation**:
   - Stores files in `storage/private-pod/` outside any static/public web root with `0600` permissions. Files are only served via `GET /api/orders/:id/proof-of-delivery` with `X-Content-Type-Options: nosniff`.
4. **Access Checks**:
   - `POST`: Only the assigned `courierId` when `order.status === 'out_for_delivery'`.
   - `GET`: Only the order's `customerId` or `courierId` (`403 FORBIDDEN_VIEWER` for other users).
5. **Failure Handling**:
   - Writes atomically via `<target>.tmp` → `rename`, unlinking any partial `.tmp` file on failure without updating `order.status` or leaving orphan metadata.

## API Example

```http
POST /api/orders/ord-101/proof-of-delivery
Authorization: Bearer courier-1-token
Content-Type: image/png
<binary PNG bytes>

-> 201 Created
{
  "data": {
    "orderId": "ord-101",
    "status": "delivered",
    "storedKey": "ord-101-7f4e9c12-....png",
    "mime": "image/png",
    "sizeBytes": 12
  }
}
```

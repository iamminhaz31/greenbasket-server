// Checks the profile form
export function validateProfile(input) {
  const errors = {};

  const name = typeof input?.name === "string" ? input.name.trim() : "";
  const image = typeof input?.image === "string" ? input.image.trim() : "";
  const phone = typeof input?.phone === "string" ? input.phone.replace(/[\s-]/g, "") : "";
  const address = typeof input?.address === "string" ? input.address.trim() : "";

  if (name.length < 2 || name.length > 60) {
    errors.name = "Name must be 2-60 characters";
  }

  if (image) {
    try {
      const url = new URL(image);
      if (!["http:", "https:"].includes(url.protocol) || image.length > 500) {
        errors.image = "Enter a valid image URL";
      }
    } catch {
      errors.image = "Enter a valid image URL (starting with https://)";
    }
  }

  if (phone && !/^(?:\+?88)?01[3-9]\d{8}$/.test(phone)) {
    errors.phone = "Enter a valid mobile number (for example 01712345678)";
  }

  if (address.length > 200) {
    errors.address = "Address can be at most 200 characters";
  }

  return { errors, data: { name, image: image || null, phone, address } };
}
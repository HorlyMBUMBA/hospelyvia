import "dotenv/config";
import pool from "./database.js";
import { getSuperAdmin } from "./super-admin.js";
import bcrypt from "bcryptjs";
import { stdin, stdout } from "node:process";

function askHidden(prompt: string): Promise<string> {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    return Promise.reject(new Error("Exécutez cette commande dans un terminal interactif."));
  }

  stdout.write(prompt);
  stdin.setEncoding("utf8");
  stdin.setRawMode(true);
  stdin.resume();

  return new Promise((resolve, reject) => {
    let value = "";
    const cleanup = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdout.write("\n");
    };
    const onData = (chunk: string) => {
      for (const character of chunk) {
        if (character === "\u0003") {
          cleanup();
          reject(new Error("Vérification annulée."));
          return;
        }
        if (character === "\r" || character === "\n") {
          cleanup();
          resolve(value);
          return;
        }
        if (character === "\u007f" || character === "\b") {
          value = Array.from(value).slice(0, -1).join("");
        } else if (character >= " ") {
          value += character;
        }
      }
    };
    stdin.on("data", onData);
  });
}

async function main(): Promise<void> {
  const admin = await getSuperAdmin();
  const email = admin?.email;
  const hash = admin?.password_hash;
  if (!email || !hash || !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(hash)) {
    throw new Error("L’adresse ou le hash bcrypt du super administrateur est absent ou invalide dans MySQL.");
  }

  let password = await askHidden(`Mot de passe de ${email} (saisie masquée) : `);
  if (Buffer.byteLength(password, "utf8") > 72) {
    password = "";
    throw new Error("Le mot de passe dépasse la limite de 72 octets prise en charge par bcrypt.");
  }

  const matches = await bcrypt.compare(password, hash);
  password = "";
  if (!matches) {
    console.error("Le mot de passe saisi ne correspond pas au hash actuellement chargé depuis MySQL.");
    process.exitCode = 1;
    return;
  }
  console.log("Le mot de passe correspond au hash bcrypt configuré dans MySQL.");
}

main().finally(() => pool.end()).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "La vérification du mot de passe a échoué.");
  process.exitCode = 1;
});

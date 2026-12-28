import bcrypt from "bcryptjs";
import "dotenv/config";
import pool from "./database.js";
import { saveSuperAdmin } from "./super-admin.js";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

function askHidden(prompt: string): Promise<string> {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    return Promise.reject(new Error("Exécutez cette commande depuis un terminal interactif."));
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
          reject(new Error("Configuration annulée."));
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
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    throw new Error("Exécutez npm run admin:setup depuis un terminal interactif.");
  }

  const prompt = createInterface({ input: stdin, output: stdout });
  let email: string;
  try {
    email = (await prompt.question("Adresse e-mail du super administrateur : ")).trim().toLowerCase();
  } finally {
    prompt.close();
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Adresse e-mail invalide.");
  }

  let password = await askHidden("Nouveau mot de passe (12 caractères minimum, saisie masquée) : ");
  let confirmation = await askHidden("Confirmez le mot de passe : ");
  if (password.length < 12 || Buffer.byteLength(password, "utf8") > 72) {
    password = "";
    confirmation = "";
    throw new Error("Le mot de passe doit contenir au moins 12 caractères et au plus 72 octets.");
  }
  if (password !== confirmation) {
    password = "";
    confirmation = "";
    throw new Error("Les mots de passe ne correspondent pas.");
  }
  confirmation = "";

  const hash = await bcrypt.hash(password, 12);
  password = "";

  await saveSuperAdmin(email, hash);
  console.log("Accès super administrateur enregistré dans MySQL. Anciennes sessions invalidées.");
}

main().finally(() => pool.end()).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "La configuration du super administrateur a échoué.");
  process.exitCode = 1;
});

-- Une base et un utilisateur dédiés au service messaging (une base par service) :
-- messaging ne peut ni lire ni modifier les données des autres services.
-- Mot de passe de développement uniquement.
CREATE ROLE messaging LOGIN PASSWORD 'messaging';
CREATE DATABASE messaging OWNER messaging;

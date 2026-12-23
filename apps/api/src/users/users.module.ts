import { Module } from "@nestjs/common";
import { RolesController, UsersController } from "./users.controller";
import { RolesService } from "./roles.service";
import { UsersService } from "./users.service";

@Module({
  controllers: [UsersController, RolesController],
  providers: [UsersService, RolesService],
  exports: [UsersService, RolesService],
})
export class UsersModule {}
